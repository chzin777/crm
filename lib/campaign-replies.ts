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
