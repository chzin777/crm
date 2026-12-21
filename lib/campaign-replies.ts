import "server-only";
import { prisma } from "@/lib/prisma";

const REPLY_WINDOW_MS = 7 * 86_400_000;

/**
 * Primeira mensagem do cliente depois do envio (até 7 dias), por contato: texto, transcrição do áudio ou indicação de mídia.
 * Uma consulta para a página toda de destinatários (/campanhas e /aniversariantes).
 */
export async function firstReplies(rows: { contactId: string | null; sentAt: Date | null; repliedAt: Date | null }[]) {
  const wanted = rows.filter((row): row is { contactId: string; sentAt: Date; repliedAt: Date } => Boolean(row.contactId && row.sentAt && row.repliedAt));
  const replies = new Map<string, { text: string; conversationId: string }>();
  if (!wanted.length) return replies;
  const since = new Date(Math.min(...wanted.map((row) => row.sentAt.getTime())));
  const inbound = await prisma.chatMessage.findMany({
    where: { author: "customer", deletedAt: null, createdAt: { gte: since }, conversation: { contactId: { in: wanted.map((row) => row.contactId) } } },
    select: { text: true, transcription: true, attachment: true, metaMedia: true, createdAt: true, conversationId: true, conversation: { select: { contactId: true } } },
    orderBy: { createdAt: "asc" },
    take: 2000,
  });
  for (const row of wanted) {
    const limit = row.sentAt.getTime() + REPLY_WINDOW_MS;
    const found = inbound.find((message) => message.conversation.contactId === row.contactId && message.createdAt >= row.sentAt && message.createdAt.getTime() <= limit);
    if (!found) continue;
    const text = (found.text || found.transcription || "").trim();
    replies.set(row.contactId, { text: text || (found.attachment || found.metaMedia ? "[mídia enviada]" : "[mensagem sem texto]"), conversationId: found.conversationId });
  }
  return replies;
}

export type RepliedContact = {
  messageId: string; contactId: string; name: string; phone: string; repliedAt: Date | null;
  reply: string; conversationId: string | null; lastInboundAt: string | null; optedOut: boolean; invalid: boolean;
};

/**
 * Todos que responderam ao disparo (até 5000), com a primeira resposta depois do envio (até 7 dias), a última mensagem
 * do cliente no WhatsApp (regra das 24h) e o opt-out (LGPD). Base dos filtros por conteúdo da resposta em /campanhas.
 */
export async function repliedContacts(campaignId: string, messageIds?: string[]): Promise<RepliedContact[]> {
  const messages = await prisma.campaignMessage.findMany({
    where: { campaignId, status: "replied", contactId: { not: null }, ...(messageIds ? { id: { in: messageIds } } : {}) },
    orderBy: { repliedAt: "desc" },
    take: 5000,
    select: { id: true, contactId: true, phone: true, sentAt: true, repliedAt: true },
  });
  const unique = new Map<string, (typeof messages)[number]>();
  for (const message of messages) if (!unique.has(message.contactId!)) unique.set(message.contactId!, message);
  const ids = [...unique.keys()];
  if (!ids.length) return [];
  const [contacts, inbound, replies] = await Promise.all([
    prisma.contact.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, phone: true, marketingOptOut: true, invalidWhatsApp: true } }),
    prisma.chatConversation.groupBy({ by: ["contactId"], where: { channel: "whatsapp", contactId: { in: ids } }, _max: { lastInboundAt: true } }),
    prisma.$queryRaw<{ contactId: string; text: string | null; transcription: string | null; media: boolean; conversationId: string }[]>`
      SELECT DISTINCT ON (cm."contactId") cm."contactId", m.text, m.transcription,
        (m.attachment IS NOT NULL OR m."metaMedia" IS NOT NULL) AS media, m."conversationId"
      FROM "CampaignMessage" cm
      JOIN "ChatConversation" c ON c."contactId" = cm."contactId"
      JOIN "ChatMessage" m ON m."conversationId" = c.id AND m.author = 'customer' AND m."deletedAt" IS NULL
        AND m."createdAt" >= cm."sentAt" AND m."createdAt" <= cm."sentAt" + interval '7 days'
      WHERE cm."campaignId" = ${campaignId} AND cm.status = 'replied' AND cm."contactId" IS NOT NULL AND cm."sentAt" IS NOT NULL
      ORDER BY cm."contactId", m."createdAt" ASC`,
  ]);
  const contactOf = new Map(contacts.map((contact) => [contact.id, contact]));
  const lastInbound = new Map(inbound.map((row) => [row.contactId, row._max.lastInboundAt]));
  const replyOf = new Map(replies.map((row) => [row.contactId, row]));
  return ids.map((contactId) => {
    const message = unique.get(contactId)!;
    const contact = contactOf.get(contactId);
    const found = replyOf.get(contactId);
    const text = (found?.text || found?.transcription || "").trim();
    return {
      messageId: message.id,
      contactId,
      name: contact?.name ?? "",
      phone: contact?.phone || message.phone,
      repliedAt: message.repliedAt,
      reply: text || (found ? (found.media ? "[mídia enviada]" : "[mensagem sem texto]") : "[resposta não encontrada]"),
      conversationId: found?.conversationId ?? null,
      lastInboundAt: lastInbound.get(contactId)?.toISOString() ?? null,
      optedOut: Boolean(contact?.marketingOptOut),
      invalid: !contact?.phone || Boolean(contact?.invalidWhatsApp),
    };
  });
}
