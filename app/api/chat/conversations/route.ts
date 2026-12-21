import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { normalizePhone } from "@/lib/meta-whatsapp";
import { chatError, requireChatActor, scopeWhere, type ChatActor } from "@/lib/chat/access";
import { firstActiveQueue, isWindowOpen } from "@/lib/chat/conversation";
import { DISPATCH_TAG } from "@/lib/chat/dispatch-history";
import { ChatRuleError, sendAgentMessage } from "@/lib/chat/outbound";
import { consolidateByContact, firstPerContact, isSession } from "@/lib/chat/consolidate";
import { searchConversationIds } from "@/lib/chat/search-db";
import { regionFilters } from "@/lib/chat/region-filter";
import { conversationInclude, serializeConversation } from "@/lib/chat/serialize";
import { RECENT_CLOSED_DAYS, SLA_BREACH_MINUTES, type ChatCounts } from "@/lib/chat/types";

const PAGE_SIZE = 40;
/** Recarga em tempo real repõe tudo o que já estava na tela (até este teto) numa consulta só. */
const MAX_LIMIT = 200;
const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
const OPEN: Prisma.ChatConversationWhereInput = { closedAt: null };

function tabWhere(tab: string, actor: ChatActor): Prisma.ChatConversationWhereInput {
  if (tab === "queue") return { status: "waiting", closedAt: null };
  if (tab === "mine") return { assigneeId: actor.id, ...OPEN };
  if (tab === "unread") return { unreadCount: { gt: 0 }, ...OPEN };
  if (tab === "campaigns") return { campaignId: { not: null }, ...OPEN };
  // Lembretes de retorno do próprio atendente, inclusive em conversa já encerrada (o retorno reabre o contato).
  if (tab === "followups") return { followUps: { some: { userId: actor.id, status: "PENDING" } } };
  return OPEN;
}

/** Na fila há mais tempo que o limite de espera. */
const slaBreachedWhere = (): Prisma.ChatConversationWhereInput => ({
  status: "waiting",
  closedAt: null,
  waitingSince: { lte: new Date(Date.now() - SLA_BREACH_MINUTES * 60_000) },
});

/**
 * Busca no banco inteiro: cliente por nome (sem acento/maiúscula), telefone (inteiro ou final, com/sem 55 e 9º dígito)
 * ou número da OS do VMSet; ou então assunto, etiqueta e texto das mensagens. Todos os termos precisam bater.
 */
async function searchWhere(search: string): Promise<Prisma.ChatConversationWhereInput[]> {
  if (!search) return [];
  return [{ id: { in: await searchConversationIds(search) } }];
}

const newConversationBody = z.object({
  contactId: z.string().min(1),
  text: z.string().max(4096).default(""),
  template: z.object({
    name: z.string().min(1),
    language: z.string().min(1),
    params: z.array(z.string()).default([]),
    headerParams: z.array(z.string()).default([]),
    headerMedia: z.object({
      kind: z.enum(["image", "video", "document"]),
      name: z.string().min(1).max(200),
      mime: z.string().min(1).max(120),
      size: z.number().int().positive(),
      key: z.string().min(1),
    }).optional(),
  }).optional(),
});

/** Inicia conversa pelo atendente; se o contato já tiver uma aberta, a primeira mensagem sai nela. */
export async function POST(request: Request) {
  const guard = await requireChatActor("chat.assume", ["chat"]);
  if (guard.response) return guard.response;
  const { actor } = guard;

  const parsed = newConversationBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return chatError("Dados inválidos.", 400);
  const { contactId, template } = parsed.data;
  const text = parsed.data.text.trim();
  // O arquivo precisa ter sido enviado por esta pessoa em /api/chat/media.
  if (template?.headerMedia && !template.headerMedia.key.startsWith(`chat/upload/${actor.id}/`)) return chatError("Anexo inválido.", 400);

  const open = await prisma.chatConversation.findUnique({ where: { openKey: contactId } });
  if (open) {
    const visible = await prisma.chatConversation.findFirst({ where: { AND: [{ id: open.id }, scopeWhere(actor)] }, select: { id: true } });
    if (!visible) return chatError("Este contato já está em atendimento em outra fila.", 409);
    if (!template && !text) return NextResponse.json({ id: open.id, existing: true });
    try {
      await sendAgentMessage(actor, open, { text, internal: false, template });
      return NextResponse.json({ id: open.id, existing: true });
    } catch (error) {
      if (error instanceof ChatRuleError) return chatError(error.message, error.status, { code: error.code });
      console.error("[chat] falha ao enviar na conversa aberta:", error);
      return chatError("Não foi possível enviar a mensagem.", 500);
    }
  }

  const contact = await prisma.contact.findUnique({ where: { id: contactId }, select: { phone: true } });
  if (!contact?.phone) return chatError("Contato sem telefone.", 422);

  const last = await prisma.chatConversation.aggregate({ where: { contactId, channel: "whatsapp" }, _max: { lastInboundAt: true } });
  const lastInboundAt = last._max.lastInboundAt;
  if (!template && !isWindowOpen(lastInboundAt)) {
    return chatError("Sem janela de 24h aberta: escolha um modelo aprovado.", 422, { code: "window_closed" });
  }

  let phone: string;
  try {
    phone = normalizePhone(contact.phone);
  } catch {
    return chatError("Telefone do contato inválido.", 422);
  }

  try {
    const queue = await firstActiveQueue();
    const conversation = await prisma.chatConversation.create({
      data: { contactId, phone, openKey: contactId, queueId: actor.queueIds[0] ?? queue?.id ?? null, assigneeId: actor.id, status: "in_progress", lastInboundAt },
    });
    if (template || text) await sendAgentMessage(actor, conversation, { text, internal: false, template });
    return NextResponse.json({ id: conversation.id, existing: false }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return chatError("Este contato acabou de abrir uma conversa. Atualize a lista.", 409);
    }
    if (error instanceof ChatRuleError) return chatError(error.message, error.status, { code: error.code });
    console.error("[chat] falha ao criar conversa:", error);
    return chatError("Não foi possível iniciar a conversa.", 500);
  }
}

export async function GET(request: Request) {
  const guard = await requireChatActor();
  if (guard.response) return guard.response;
  const { actor } = guard;

  const url = new URL(request.url);
  const requestedTab = url.searchParams.get("tab") ?? "queue";
  const searchText = (url.searchParams.get("search") ?? "").trim();
  // Com busca, procura em todas as conversas (abertas e encerradas, 1 por cliente), não só na aba aberta;
  // a aba de lembretes segue com o próprio filtro.
  const tab = searchText && requestedTab !== "followups" ? "all" : requestedTab;
  const channel = url.searchParams.get("channel") === "instagram" ? "instagram" : "whatsapp";
  const queueId = url.searchParams.get("queueId");
  const priority = PRIORITIES.find((item) => item === url.searchParams.get("priority"));
  const search = searchText;
  // Atendente: "all"/omitido = todos; "unassigned" = sem atendente (fila ou IA); senão, o id do atendente.
  const assignee = (url.searchParams.get("assigneeId") ?? "").trim().slice(0, 64);
  const assigneeFilter: Prisma.ChatConversationWhereInput[] = !assignee || assignee === "all" ? [] : [{ assigneeId: assignee === "unassigned" ? null : assignee }];
  const offset = Math.max(0, Math.floor(Number(url.searchParams.get("cursor")) || 0));
  const pageSize = Math.min(MAX_LIMIT, Math.max(1, Math.floor(Number(url.searchParams.get("limit")) || PAGE_SIZE)));

  const filters: Prisma.ChatConversationWhereInput[] = [
    scopeWhere(actor),
    // Cada tela mostra só o seu canal: /chat (WhatsApp) e /instagram (directs).
    { channel },
    ...(queueId ? [{ queueId }] : []),
    ...(priority ? [{ priority }] : []),
    ...(await searchWhere(search)),
    ...assigneeFilter,
    // Loja/Estado: só visão global; para os demais o servidor ignora (o escopo de fila acima segue valendo).
    ...(await regionFilters(actor, url.searchParams.get("store"), url.searchParams.get("uf"))),
  ];

  // "Todas" e "Encerradas": 1 entrada por contato (o atendimento mais recente), calculada sobre os filtros/busca.
  // Nas demais abas ela só alimenta os contadores, então reaproveita o cálculo recente (é a consulta mais pesada da rota).
  const listsByContact = tab === "all" || tab === "closed";
  // Sem busca, "Todas" vira a fila de trabalho: abertas primeiro, depois só as encerradas recentes.
  const recentOnly = !search;
  const byContact = listsByContact ? loadByContact(filters, channel, recentOnly) : null;
  if (byContact) rememberContactTotals(filters, recentOnly, byContact);
  const contacts: Promise<ContactTotals> = byContact ?? cachedContactTotals(filters, channel, recentOnly);

  // A aba de lembretes mostra o retorno mais próximo primeiro (1 por contato).
  if (tab === "followups") {
    const due = await prisma.followUp.groupBy({
      by: ["conversationId"],
      where: { userId: actor.id, status: "PENDING", conversation: { AND: filters } },
      _min: { dueAt: true },
    });
    due.sort((a, b) => (a._min.dueAt?.getTime() ?? 0) - (b._min.dueAt?.getTime() ?? 0));
    const owners = await prisma.chatConversation.findMany({ where: { id: { in: due.map((item) => item.conversationId) } }, select: { id: true, contactId: true } });
    const contactOf = new Map(owners.map((row) => [row.id, row.contactId]));
    const unique = firstPerContact(due, (item) => contactOf.get(item.conversationId));
    const page = unique.slice(offset, offset + pageSize).map((item) => item.conversationId);
    const [rows, counts] = await Promise.all([
      prisma.chatConversation.findMany({ where: { id: { in: page } }, include: conversationInclude }),
      tabCounts(actor, filters, contacts),
    ]);
    const items = await withSessionTotals(page.flatMap((id) => rows.filter((row) => row.id === id)));
    return NextResponse.json({ items, nextCursor: unique.length > offset + pageSize ? offset + pageSize : null, hasMore: unique.length > offset + pageSize, total: unique.length, counts });
  }

  if (byContact) {
    const [{ all, closed }, counts] = await Promise.all([byContact, tabCounts(actor, filters, contacts)]);
    const entries = tab === "all" ? all : closed;
    const page = entries.slice(offset, offset + pageSize);
    const rows = await prisma.chatConversation.findMany({ where: { id: { in: page.map((entry) => entry.id) } }, include: conversationInclude });
    const byId = new Map(rows.map((row) => [row.id, row]));
    const items = await withSessionTotals(page.flatMap((entry) => (byId.has(entry.id) ? [byId.get(entry.id)!] : [])));
    return NextResponse.json({ items, nextCursor: entries.length > offset + pageSize ? offset + pageSize : null, hasMore: entries.length > offset + pageSize, total: entries.length, searchedAllTabs: tab !== requestedTab, counts });
  }

  // Abas de conversas abertas: o openKey único já garante no máximo 1 por contato.
  const [rows, counts] = await Promise.all([
    prisma.chatConversation.findMany({
      where: { AND: [tabWhere(tab, actor), ...filters] },
      include: conversationInclude,
      // Aguardando: ordem real da fila (quem espera há mais tempo primeiro); as demais, a mensagem mais recente.
      orderBy: tab === "queue"
        ? [{ waitingSince: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }, { id: "asc" }]
        : [{ lastMessageAt: { sort: "desc", nulls: "last" } }, { id: "asc" }],
      skip: offset,
      take: pageSize + 1,
    }),
    tabCounts(actor, filters, contacts),
  ]);

  return NextResponse.json({
    // Posição na fila (pódio 1º/2º/3º na tela): só sem busca/prioridade, que mudariam a ordem real.
    items: (await withSessionTotals(rows.slice(0, pageSize))).map((item, index) => ({ ...item, queuePosition: tab === "queue" && !search && !priority && !assigneeFilter.length ? offset + index + 1 : null })),
    nextCursor: rows.length > pageSize ? offset + pageSize : null,
    hasMore: rows.length > pageSize,
    counts,
  });
}

/** Conversas que passam nos filtros, consolidadas por contato para "Todas" e "Encerradas". */
async function loadByContact(filters: Prisma.ChatConversationWhereInput[], channel: string, recentOnly = false) {
  const [rows, open] = await Promise.all([
    // Envio de campanha sem resposta (encerrado) nunca entra na lista e é mais de 90% da tabela: fica no banco, senão
    // cada atualização do /chat traria dezenas de milhares de linhas só para descartar.
    prisma.chatConversation.findMany({
      where: { AND: [...filters, { OR: [{ closedAt: null }, { NOT: { tags: { has: DISPATCH_TAG } } }] }] },
      select: { id: true, contactId: true, status: true, tags: true, closedAt: true, lastMessageAt: true, createdAt: true },
    }),
    // Aberta em qualquer fila (mesmo fora do escopo do atendente) tira o cliente das encerradas.
    prisma.chatConversation.findMany({ where: { closedAt: null, channel }, select: { contactId: true } }),
  ]);
  const openContactIds = new Set(open.map((row) => row.contactId));
  const allOptions = recentOnly ? { openFirst: true, recentSince: Date.now() - RECENT_CLOSED_DAYS * 86_400_000 } : {};
  return { all: consolidateByContact(rows, "all", openContactIds, allOptions), closed: consolidateByContact(rows, "closed", openContactIds) };
}

type ConversationRow = Parameters<typeof serializeConversation>[0];

/** Total de atendimentos de cada contato no banco (sem os envios de campanha sem resposta). */
async function withSessionTotals(rows: ConversationRow[]) {
  const contactIds = [...new Set(rows.map((row) => row.contactId))];
  const totals = contactIds.length
    ? await prisma.chatConversation.groupBy({ by: ["contactId"], where: { contactId: { in: contactIds }, NOT: { tags: { has: DISPATCH_TAG } } }, _count: { _all: true } })
    : [];
  const byContact = new Map(totals.map((row) => [row.contactId, row._count._all]));
  return rows.map((row) => ({ ...serializeConversation(row), totalSessions: Math.max(1, byContact.get(row.contactId) ?? (isSession(row) ? 1 : 0)) }));
}

type ContactTotals = { all: { length: number }; closed: { length: number } };

/** Totais de "Todas"/"Encerradas" por filtro, guardados por alguns segundos para as abas que só exibem o número. */
const CONTACT_TOTALS_TTL_MS = 20_000;
const CONTACT_TOTALS_MAX = 100;
const contactTotals = new Map<string, { at: number; value: Promise<ContactTotals> }>();

function rememberContactTotals(filters: Prisma.ChatConversationWhereInput[], recentOnly: boolean, value: Promise<ContactTotals>) {
  const key = JSON.stringify([recentOnly, filters]);
  const totals = value.then(({ all, closed }) => ({ all: { length: all.length }, closed: { length: closed.length } }));
  totals.catch(() => contactTotals.delete(key));
  contactTotals.delete(key);
  contactTotals.set(key, { at: Date.now(), value: totals });
  while (contactTotals.size > CONTACT_TOTALS_MAX) contactTotals.delete(contactTotals.keys().next().value!);
}

function cachedContactTotals(filters: Prisma.ChatConversationWhereInput[], channel: string, recentOnly: boolean): Promise<ContactTotals> {
  const hit = contactTotals.get(JSON.stringify([recentOnly, filters]));
  if (hit && Date.now() - hit.at < CONTACT_TOTALS_TTL_MS) return hit.value;
  // Mesmo recorte da aba "Todas" (sem busca, só abertas + encerradas recentes) para o contador bater com a lista.
  const fresh = loadByContact(filters, channel, recentOnly);
  rememberContactTotals(filters, recentOnly, fresh);
  return fresh;
}

async function tabCounts(actor: ChatActor, filters: Prisma.ChatConversationWhereInput[], contacts: Promise<ContactTotals>): Promise<ChatCounts> {
  const count = (where: Prisma.ChatConversationWhereInput) => prisma.chatConversation.count({ where: { AND: [where, ...filters] } });
  const [queue, mine, byContact, unread, campaigns, followups, followupsOverdue, slaBreached] = await Promise.all([
    count(tabWhere("queue", actor)),
    count(tabWhere("mine", actor)),
    contacts,
    count(tabWhere("unread", actor)),
    count(tabWhere("campaigns", actor)),
    count(tabWhere("followups", actor)),
    count({ followUps: { some: { userId: actor.id, status: "PENDING", dueAt: { lte: new Date() } } } }),
    count(slaBreachedWhere()),
  ]);
  return { queue, mine, all: byContact.all.length, closed: byContact.closed.length, unread, campaigns, followups, followupsOverdue, slaBreached };
}
