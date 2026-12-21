export type InstagramStatus = {
  canConfigure: boolean;
  unread: number;
  pending: number;
  account: { username: string; lastSyncAt: string | null; lastWebhookAt: string | null; lastError: string | null; directsPending: boolean; connectedAt: string; connectedByName: string } | null;
  webhook: { url: string; verifyToken: string | null } | null;
};
export type CommentFilter = "pending" | "all" | "hidden";
export type Post = { id: string; total: number; pending: number; caption: string; permalink: string | null; imageUrl: string | null; createdAt: string | null };
export type MediaItem = {
  id: string; caption: string; permalink: string | null; imageUrl: string | null; createdAt: string | null; mediaType: string | null; productType: string | null;
  likeCount: number | null; commentsCount: number | null; insights: Record<string, number> | null;
};
export type PostDetail = MediaItem & { insightsReady: boolean; moreComments: boolean; files: { id: string; video: boolean; url: string | null; poster: string | null }[] };
export type StoryItem = MediaItem & { live: boolean; expiresAt: string | null; fileUrl: string | null };
export type Overview = { username: string; followers: number | null; posts: number | null; days: number; insights: boolean; totals: Record<string, number>; cities: { name: string; value: number }[]; states: { name: string; value: number }[] };
export type Comment = {
  id: string; mediaId: string; parentId: string | null; username: string; text: string; hidden: boolean; handledAt: string | null; handledByName: string | null;
  replyText: string | null; privateReplyText: string | null; createdAt: string;
  parent: { username: string; text: string } | null;
  media: { caption: string; permalink: string | null; imageUrl: string | null } | null;
};

export const dateTime = (value: string) => new Date(value).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
export const compact = (value: number) => new Intl.NumberFormat("pt-BR", { notation: value >= 10_000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value);
export const REFRESH_MS = 15_000;
export const errorText = (error: unknown) => (error instanceof Error ? error.message : "Tente de novo.");
