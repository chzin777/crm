import { NextResponse } from "next/server";
import type { CampaignMessageStatus, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getUserAccess, requireModule } from "@/lib/api-auth";
import { getBulkJob } from "@/lib/bulk-dispatch";
import { BIRTHDAY_DISPATCH_PREFIX } from "@/lib/birthdays";
import { firstReplies } from "@/lib/campaign-replies";

const PAGE_SIZE = 25;
const AUDIENCE_LIMIT = 5000;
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

  // Público do novo disparo para quem respondeu (mesmo recorte de busca do painel): sem opt-out (LGPD) nem número
  // inválido, 1 por contato, com a última mensagem do cliente para a regra das 24h.
  if (url.searchParams.get("audience") === "replied") {
    const replied = await prisma.campaignMessage.findMany({
      where: { ...where, status: "replied", contactId: { not: null } },
      orderBy: { repliedAt: "desc" },
      take: AUDIENCE_LIMIT,
      select: { contactId: true },
    });
    const ids = [...new Set(replied.map((row) => row.contactId!))];
    const [contacts, inbound] = await Promise.all([
      prisma.contact.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, phone: true, marketingOptOut: true, invalidWhatsApp: true } }),
      prisma.chatConversation.groupBy({ by: ["contactId"], where: { contactId: { in: ids } }, _max: { lastInboundAt: true } }),
    ]);
    const lastInbound = new Map(inbound.map((row) => [row.contactId, row._max.lastInboundAt]));
    const byId = new Map(contacts.map((contact) => [contact.id, contact]));
    const eligible = ids.flatMap((contactId) => {
      const contact = byId.get(contactId);
      if (!contact?.phone || contact.marketingOptOut || contact.invalidWhatsApp) return [];
      return [{ contactId, nome: contact.name, telefone: contact.phone, lastInboundAt: lastInbound.get(contactId)?.toISOString() ?? null }];
    });
    return NextResponse.json({
      data: eligible,
      optedOut: contacts.filter((contact) => contact.marketingOptOut).length,
      invalid: contacts.filter((contact) => !contact.marketingOptOut && (contact.invalidWhatsApp || !contact.phone)).length,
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
