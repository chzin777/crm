import type { InstagramAttachment } from "@/lib/instagram/payload";

export type InstagramStatus = {
  canConfigure: boolean;
  unread: number;
  pending: number;
  account: { username: string; lastSyncAt: string | null; lastWebhookAt: string | null; lastError: string | null } | null;
  webhook: { url: string; verifyToken: string | null } | null;
};
export type Thread = { id: string; username: string; name: string; pictureUrl: string | null; preview: string; unread: number; lastMessageAt: string; lastInboundAt: string | null };
export type Message = { id: string; inbound: boolean; text: string; attachments: InstagramAttachment[] | null; deleted: boolean; sentByName: string | null; createdAt: string };
export type Comment = {
  id: string; parentId: string | null; username: string; text: string; hidden: boolean; handledAt: string | null; handledByName: string | null;
  replyText: string | null; privateReplyText: string | null; createdAt: string;
  media: { caption: string; permalink: string | null; imageUrl: string | null } | null;
};

export const dateTime = (value: string) => new Date(value).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
export const REFRESH_MS = 15_000;
export const errorText = (error: unknown) => (error instanceof Error ? error.message : "Tente de novo.");
