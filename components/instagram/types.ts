export type InstagramStatus = {
  canConfigure: boolean;
  unread: number;
  pending: number;
  account: { username: string; lastSyncAt: string | null; lastWebhookAt: string | null; lastError: string | null; directsPending: boolean; connectedAt: string; connectedByName: string } | null;
  webhook: { url: string; verifyToken: string | null } | null;
};
export type CommentFilter = "pending" | "all" | "hidden";
export type Post = { id: string; total: number; pending: number; caption: string; permalink: string | null; imageUrl: string | null; createdAt: string | null };
export type Comment = {
  id: string; mediaId: string; parentId: string | null; username: string; text: string; hidden: boolean; handledAt: string | null; handledByName: string | null;
  replyText: string | null; privateReplyText: string | null; createdAt: string;
  parent: { username: string; text: string } | null;
  media: { caption: string; permalink: string | null; imageUrl: string | null } | null;
};

export const dateTime = (value: string) => new Date(value).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
export const REFRESH_MS = 15_000;
export const errorText = (error: unknown) => (error instanceof Error ? error.message : "Tente de novo.");
