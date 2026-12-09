import { NextResponse } from "next/server";
import type { CampaignMessageStatus, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getUserAccess, requireModule } from "@/lib/api-auth";
import { getBulkJob } from "@/lib/bulk-dispatch";
import { BIRTHDAY_DISPATCH_PREFIX } from "@/lib/birthdays";
import { firstReplies, repliedContacts } from "@/lib/campaign-replies";
import { filterReplies, groupReplies, hasReplyFilter, type ReplyFilter } from "@/lib/campaign-reply-filter";
import { insideWindow, splitByWindow } from "@/lib/whatsapp-window";

const PAGE_SIZE = 25;
const STATUSES: CampaignMessageStatus[] = ["queued", "sent", "delivered", "read", "replied", "failed"];

/** Destinatários de um disparo com o status individual, paginados e com busca por nome ou telefone. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = await requireModule("campanhas", "aniversariantes");
  if (guard.response) return guard.response;
  const { id } = await context.params;
  // Só com /aniversariantes: apenas os disparos de aniversário (lotes "Aniversariantes…"), como na aba Disparos.
  if (!(await getUserAccess(guard.user.id))?.modules.campanhas) {
    const job = id.startsWith("bulk:") ? await getBulkJob(id.slice(5), guard.user.id, true) : null;
    if (!job?.stageName.startsWith(BIRTHDAY_DISPATCH_PREFIX)) return NextResponse.json({ error: "Sem permissão para esta ação." }, { status: 403 });
  }
  const url = new URL(request.url);
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  const q = (url.searchParams.get("q") ?? "").trim();
  const statusParam = url.searchParams.get("status") as CampaignMessageStatus | null;

  const where: Prisma.CampaignMessageWhereInput = { campaignId: id };
  if (statusParam && STATUSES.includes(statusParam)) where.status = statusParam;
  if (q) {
    const digits = q.replace(/\D/g, "");
    const contacts = await prisma.contact.findMany({ where: { name: { contains: q, mode: "insensitive" } }, select: { id: true }, take: 500 });
    where.OR = [
      ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
      ...(contacts.length > 0 ? [{ contactId: { in: contacts.map((contact) => contact.id) } }] : []),
    ];
    if (where.OR.length === 0) return NextResponse.json({ data: [], total: 0, page, pageSize: PAGE_SIZE });
  }

  // Filtros pelo conteúdo da resposta (respondeu o quê) e pela janela de 24h: valem na lista "Responderam" e no
  // público do novo disparo, sobre todos que responderam (não só a página), com a busca por nome/telefone acima.
  const replyFilter: ReplyFilter = {
    group: url.searchParams.get("reply"),
    text: url.searchParams.get("replyText"),
    excludeNegative: url.searchParams.get("noNegative") === "1",
    window: (["inside", "outside"] as const).find((item) => item === url.searchParams.get("window")) ?? "all",
  };
  const audience = url.searchParams.get("audience") === "replied";
  if (audience || (statusParam === "replied" && (hasReplyFilter(replyFilter) || url.searchParams.get("summary") === "1"))) {
    const scoped = q ? (await prisma.campaignMessage.findMany({ where: { ...where, status: "replied" }, select: { id: true }, take: 5000 })).map((row) => row.id) : undefined;
    const all = await repliedContacts(id, scoped);
    const matched = filterReplies(all, replyFilter);
    const eligible = matched.filter((item) => !item.optedOut && !item.invalid);
    if (audience) {
      return NextResponse.json({
        data: eligible.map((item) => ({ contactId: item.contactId, nome: item.name, telefone: item.phone, lastInboundAt: item.lastInboundAt })),
        matched: matched.length,
        optedOut: matched.filter((item) => item.optedOut).length,
        invalid: matched.filter((item) => !item.optedOut && item.invalid).length,
      }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }
    const split = splitByWindow(eligible);
    return NextResponse.json({
      data: matched.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((item) => ({
        id: item.messageId, name: item.name, phone: item.phone, status: "replied", at: (item.repliedAt ?? new Date()).toISOString(),
        failureReason: null, reply: item.reply, conversationId: item.conversationId,
        window: insideWindow(item.lastInboundAt) ? "inside" : "outside", optedOut: item.optedOut,
      })),
      total: matched.length,
      page,
      pageSize: PAGE_SIZE,
      summary: {
        // Atalhos calculados sobre todos que responderam (com a busca por nome): a contagem não some ao escolher um.
        groups: groupReplies(all),
        replied: all.length,
        matched: matched.length,
        eligible: eligible.length,
        optedOut: matched.filter((item) => item.optedOut).length,
        inside: split.inside.length,
        outside: split.outside.length,
      },
    }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  }

  const [total, rows] = await Promise.all([
    prisma.campaignMessage.count({ where }),
    prisma.campaignMessage.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: { id: true, contactId: true, phone: true, status: true, sentAt: true, deliveredAt: true, readAt: true, repliedAt: true, failedAt: true, failureReason: true, createdAt: true },
    }),
  ]);
  const contactIds = rows.map((row) => row.contactId).filter((value): value is string => Boolean(value));
  const [contacts, replies] = await Promise.all([
    contactIds.length ? prisma.contact.findMany({ where: { id: { in: contactIds } }, select: { id: true, name: true } }) : Promise.resolve([]),
    firstReplies(rows),
  ]);
  const names = new Map(contacts.map((contact) => [contact.id, contact.name]));

  return NextResponse.json({
    data: rows.map((row) => ({
      id: row.id,
      name: row.contactId ? names.get(row.contactId) ?? "" : "",
      phone: row.phone,
      status: row.status,
      at: (row.repliedAt ?? row.readAt ?? row.deliveredAt ?? row.sentAt ?? row.failedAt ?? row.createdAt).toISOString(),
      failureReason: row.failureReason,
      // Resposta do cliente (primeira mensagem depois do envio) e atalho para a conversa.
      reply: row.contactId && row.repliedAt ? replies.get(row.contactId)?.text ?? null : null,
      conversationId: row.contactId && row.repliedAt ? replies.get(row.contactId)?.conversationId ?? null : null,
    })),
    total,
    page,
    pageSize: PAGE_SIZE,
  }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
