import "server-only";
import type { ChatMessage } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import { isWindowOpen } from "@/lib/chat/conversation";
import type { ChatAttachment } from "@/lib/chat/media-rules";
import type { ChatInteractiveList } from "@/lib/chat/types";
import { instagramAvatarUrl } from "@/lib/chat/phone";
import { maskCpfDigits } from "@/lib/chat/search";
import { contactTier } from "@/lib/scoring";

export const conversationInclude = {
  contact: { select: { name: true, email: true, segment: true, category: true, store: true, cpfDigits: true, avatarUrl: true, tier: true, score: true, scoreUpdatedAt: true } },
  queue: { select: { id: true, name: true, color: true } },
  assignee: { select: { id: true, name: true } },
  messages: {
    where: { internal: false },
    orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
    take: 1,
    select: { text: true, author: true, delivery: true, attachment: true, createdAt: true },
  },
  aiPendingActions: { where: { status: "pending" }, take: 1, select: { id: true } },
  followUps: {
    where: { status: "PENDING" as const },
    orderBy: { dueAt: "asc" as const },
    take: 1,
    select: { dueAt: true, note: true },
  },
} satisfies Prisma.ChatConversationInclude;

type ConversationRow = Prisma.ChatConversationGetPayload<{ include: typeof conversationInclude }>;

export function serializeConversation(row: ConversationRow) {
  const last = row.messages[0];
  const attachment = last?.attachment as ChatAttachment | null | undefined;
  return {
    id: row.id,
    contactId: row.contactId,
    name: row.contact.name,
    phone: row.phone,
    channel: row.channel === "instagram" ? ("instagram" as const) : ("whatsapp" as const),
    /** @usuário do Instagram (sem o @). */
    handle: row.channelHandle,
    /** Direct: foto que a equipe enviou ou a do perfil no Instagram. */
    avatarUrl: row.channel === "instagram" ? row.contact.avatarUrl ?? instagramAvatarUrl(row.phone) : null,
    /** Só para diferenciar homônimos na busca: ***.456.789-**. */
    cpfMasked: maskCpfDigits(row.contact.cpfDigits),
    tier: contactTier(row.contact),
    email: row.contact.email,
    segment: row.contact.segment,
    store: row.contact.store,
    category: row.contact.category,
    status: row.status,
    priority: row.priority,
    subject: row.subject,
    unreadCount: row.unreadCount,
    waitingSince: row.waitingSince,
    lastMessageAt: row.lastMessageAt,
    closedAt: row.closedAt,
    tags: row.tags,
    campaign: row.campaignId && row.campaignName ? { id: row.campaignId, name: row.campaignName } : null,
    queue: row.queue,
    assignee: row.assignee,
    windowOpen: isWindowOpen(row.lastInboundAt),
    lastMessage: last ? { text: last.text, author: last.author, delivery: last.delivery, attachmentKind: attachment?.kind ?? null } : null,
    followUp: row.followUps[0] ? { dueAt: row.followUps[0].dueAt.toISOString(), note: row.followUps[0].note } : null,
    financialApprovalPending: row.aiPendingActions.length > 0,
  };
}

export function serializeMessage(message: ChatMessage) {
  const attachment = message.attachment as ChatAttachment | null;
  const metaMedia = message.metaMedia as { id?: string; kind?: string; interactive?: ChatInteractiveList } | null;
  return {
    id: message.id,
    conversationId: message.conversationId,
    interactive: metaMedia?.interactive?.type === "list" ? metaMedia.interactive : null,
    pendingMedia: !attachment && metaMedia?.id ? metaMedia.kind ?? null : null,
    author: message.author,
    authorName: message.authorName,
    text: message.text,
    delivery: message.delivery,
    failureReason: message.failureReason,
    internal: message.internal,
    replyTo: message.replyTo,
    createdAt: message.createdAt,
    attachment: attachment ? { kind: attachment.kind, name: attachment.name, mime: attachment.mime, size: attachment.size } : null,
    transcription: attachment?.kind === "audio" && message.transcriptionStatus ? { status: message.transcriptionStatus, text: message.transcription } : null,
  };
}
