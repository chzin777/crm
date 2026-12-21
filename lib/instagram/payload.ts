/** Leitura dos eventos do Instagram (webhook e consulta), sem banco nem rede. Testado em tests/instagram.test.ts. */

export type InstagramAttachment = { type: string; url: string | null };
export type InstagramMessageEvent = { kind: "message"; id: string; threadId: string; inbound: boolean; text: string; attachments: InstagramAttachment[]; at: Date; username?: string; replyToId?: string };
export type InstagramCommentEvent = { kind: "comment"; id: string; mediaId: string; parentId: string | null; fromId: string | null; username: string; text: string; own: boolean; at: Date; hidden?: boolean };
export type InstagramEvent = InstagramMessageEvent | InstagramCommentEvent | { kind: "deleted"; id: string };

export type AccountIdentity = { igUserId: string; username: string };

type RawMessaging = {
  sender?: { id?: string };
  recipient?: { id?: string };
  timestamp?: number;
  message?: {
    mid?: string;
    text?: string;
    is_echo?: boolean;
    is_deleted?: boolean;
    is_unsupported?: boolean;
    attachments?: { type?: string; payload?: { url?: string } }[];
    reply_to?: { mid?: string; story?: { url?: string } };
  };
};
type RawCommentValue = { id?: string; comment_id?: string; parent_id?: string; text?: string; from?: { id?: string; username?: string }; media?: { id?: string } };
type RawEntry = { id?: string; time?: number; messaging?: RawMessaging[]; changes?: { field?: string; value?: RawCommentValue }[] };

const LABELS: Record<string, string> = { image: "Foto", video: "Vídeo", audio: "Áudio", file: "Arquivo", share: "Post compartilhado", ig_post: "Post compartilhado", reel: "Reel", ig_reel: "Reel", story: "Story", ig_story: "Story", story_mention: "Menção em story", story_reply: "Resposta a story", unsupported: "Mensagem que só abre no Instagram" };
export const attachmentLabel = (type: string) => LABELS[type] ?? "Anexo";

const isOwn = (from: { id?: string; username?: string } | undefined, account: AccountIdentity) =>
  from?.id === account.igUserId || (Boolean(account.username) && from?.username === account.username);

/** A Meta manda segundos em alguns eventos e milissegundos em outros. */
export function eventDate(value: number | string | undefined): Date {
  const date = typeof value === "number" ? new Date(value < 1e12 ? value * 1000 : value) : new Date(value ?? Number.NaN);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

/** Eventos do webhook que são desta conta. */
export function parseWebhook(payload: unknown, account: AccountIdentity): InstagramEvent[] {
  const body = payload as { object?: string; entry?: RawEntry[] } | null;
  if (body?.object !== "instagram") return [];
  const events: InstagramEvent[] = [];
  for (const entry of body.entry ?? []) {
    if (entry.id !== account.igUserId) continue;
    for (const item of entry.messaging ?? []) {
      const message = item.message;
      if (!message?.mid) continue;
      if (message.is_deleted) {
        events.push({ kind: "deleted", id: message.mid });
        continue;
      }
      const inbound = !message.is_echo && item.sender?.id !== account.igUserId;
      const threadId = inbound ? item.sender?.id : item.recipient?.id;
      if (!threadId || threadId === account.igUserId) continue;
      const attachments: InstagramAttachment[] = (message.attachments ?? []).map((file) => ({ type: file.type ?? "file", url: file.payload?.url ?? null }));
      if (message.reply_to?.story) attachments.unshift({ type: "story_reply", url: message.reply_to.story.url ?? null });
      if (message.is_unsupported) attachments.push({ type: "unsupported", url: null });
      events.push({ kind: "message", id: message.mid, threadId, inbound, text: message.text ?? "", attachments, at: eventDate(item.timestamp), ...(message.reply_to?.mid ? { replyToId: message.reply_to.mid } : {}) });
    }
    for (const change of entry.changes ?? []) {
      const value = change.value;
      const id = value?.comment_id ?? value?.id;
      if (change.field !== "comments" || !value || !id || !value.media?.id) continue;
      events.push({
        kind: "comment", id, mediaId: value.media.id, parentId: value.parent_id ?? null, fromId: value.from?.id ?? null, username: value.from?.username ?? "",
        text: value.text ?? "", own: isOwn(value.from, account), at: eventDate(entry.time),
      });
    }
  }
  return events;
}

export type RawComment = { id: string; text?: string; timestamp?: string; username?: string; from?: { id?: string; username?: string }; hidden?: boolean; replies?: { data?: RawComment[] } };

/** Comentários de um post pela consulta: os de clientes primeiro, para a resposta da loja achar quem ela responde. */
export function parseMediaComments(mediaId: string, comments: RawComment[], account: AccountIdentity): InstagramCommentEvent[] {
  const read = (raw: RawComment, parentId: string | null): InstagramCommentEvent => {
    const from = { id: raw.from?.id, username: raw.from?.username ?? raw.username };
    return { kind: "comment", id: raw.id, mediaId, parentId, fromId: from.id ?? null, username: from.username ?? "", text: raw.text ?? "", own: isOwn(from, account), at: eventDate(raw.timestamp), hidden: raw.hidden === true };
  };
  return comments
    .flatMap((comment) => [read(comment, null), ...(comment.replies?.data ?? []).map((reply) => read(reply, comment.id))])
    .sort((a, b) => Number(a.own) - Number(b.own));
}

export type RawInsight = { name: string; values?: { value?: unknown }[]; total_value?: { value?: unknown; breakdowns?: { results?: { dimension_values?: string[]; value?: number }[] }[] } };

/** Métricas da Meta em { nome: número }; o que não vier numérico fica de fora (nunca vira zero). */
export function parseInsights(rows: RawInsight[] | undefined): Record<string, number> {
  return Object.fromEntries((rows ?? []).flatMap((row) => {
    const value = row.total_value?.value ?? row.values?.[0]?.value;
    return typeof value === "number" ? [[row.name, value]] : [];
  }));
}

/**
 * Vídeo no endereço que o navegador consegue abrir. O endereço da Meta (instagram.*.fbcdn.net) redireciona os navegadores
 * para video.xx.fbcdn.net com uma resposta marcada "só para o mesmo site", que eles bloqueiam; o caminho e a assinatura são os mesmos.
 */
export function playableVideoUrl(address: string | null | undefined): string | null {
  if (!address || !URL.canParse(address)) return null;
  const url = new URL(address);
  if (url.hostname.endsWith(".fbcdn.net")) url.hostname = "video.xx.fbcdn.net";
  return url.href;
}

export type RegionCount = { name: string; value: number };
/** Seguidores por cidade ("Goiânia, Goiás") e somados por estado, do maior para o menor. */
export function parseRegions(rows: RawInsight[] | undefined): { cities: RegionCount[]; states: RegionCount[] } {
  const cities = (rows?.[0]?.total_value?.breakdowns?.[0]?.results ?? [])
    .flatMap((row) => (row.dimension_values?.length && typeof row.value === "number" ? [{ name: row.dimension_values.join(", "), value: row.value }] : []))
    .sort((a, b) => b.value - a.value);
  const states = new Map<string, number>();
  for (const city of cities) {
    const state = city.name.split(",").pop()!.trim().replace(/ \(state\)$/i, "");
    states.set(state, (states.get(state) ?? 0) + city.value);
  }
  return { cities, states: [...states].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value) };
}

export type RawConversation = {
  participants?: { data?: { id?: string; username?: string }[] };
  messages?: { data?: { id: string; created_time?: string; message?: string; from?: { id?: string; username?: string }; attachments?: { data?: { mime_type?: string; file_url?: string; image_data?: { url?: string }; video_data?: { url?: string } }[] } }[] };
};

/** Mensagens de uma conversa pela consulta, da mais antiga para a mais nova. */
export function parseConversation(conversation: RawConversation, account: AccountIdentity): InstagramMessageEvent[] {
  const person = conversation.participants?.data?.find((item) => !isOwn(item, account));
  if (!person?.id) return [];
  const threadId = person.id;
  return (conversation.messages?.data ?? [])
    .map((raw): InstagramMessageEvent => {
      const attachments = (raw.attachments?.data ?? []).map((file): InstagramAttachment =>
        file.image_data ? { type: "image", url: file.image_data.url ?? null }
          : file.video_data ? { type: "video", url: file.video_data.url ?? null }
          : { type: file.mime_type?.startsWith("audio") ? "audio" : "file", url: file.file_url ?? null });
      const text = raw.message ?? "";
      if (!text && !attachments.length) attachments.push({ type: "unsupported", url: null });
      return { kind: "message", id: raw.id, threadId, inbound: !isOwn(raw.from, account), text, attachments, at: eventDate(raw.created_time), username: person.username };
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** Limite do direct: 1000 bytes (acento e emoji contam mais de um). */
export const DIRECT_MAX_BYTES = 1000;
export const byteLength = (text: string) => new TextEncoder().encode(text).length;

/** Resposta no direct a quem comentou: uma por comentário, até 7 dias depois. */
export const PRIVATE_REPLY_MS = 7 * 24 * 60 * 60 * 1000;
