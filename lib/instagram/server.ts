import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { insideWindow } from "@/lib/whatsapp-window";
import {
  byteLength, DIRECT_MAX_BYTES, messagePreview, parseConversation, parseMediaComments, PRIVATE_REPLY_MS,
  type InstagramCommentEvent, type InstagramEvent, type InstagramMessageEvent, type RawComment, type RawConversation,
} from "@/lib/instagram/payload";

/**
 * Instagram pela página do Facebook vinculada (graph.facebook.com): o firewall da empresa intercepta
 * graph.instagram.com, então a API com login do Instagram não funciona a partir do servidor.
 */
const GRAPH = "https://graph.facebook.com/v27.0";
const ACCOUNT_ID = "main";
const REQUIRED_SCOPES = ["instagram_basic", "instagram_manage_comments", "instagram_manage_messages", "pages_show_list", "pages_read_engagement", "pages_manage_metadata"];
/** Comentário mais antigo que isto entra na primeira carga já como tratado, para a fila não nascer lotada. */
const PENDING_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const PROFILE_TTL_MS = 24 * 60 * 60 * 1000;

/** Erro com mensagem pronta para a tela. */
export class InstagramError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

type GraphFailure = { error?: { message?: string; code?: number; error_user_msg?: string } };

function graphMessage(failure: GraphFailure["error"]) {
  if (failure?.code === 190) return "O acesso ao Instagram expirou ou foi revogado. Conecte a conta de novo.";
  if (failure?.code === 10 || failure?.code === 200) return `A Meta não liberou esta ação para o app: ${failure.message ?? "permissão ausente"}`;
  if (failure?.code === 4 || failure?.code === 32 || failure?.code === 613) return "Limite de uso da Meta atingido. Tente de novo em alguns minutos.";
  return `A Meta recusou: ${failure?.error_user_msg ?? failure?.message ?? "erro desconhecido"}`;
}

async function graph<T>(path: string, token: string, init?: { method: "POST"; body?: unknown }): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${GRAPH}/${path}`, {
      method: init?.method ?? "GET",
      headers: { Authorization: `Bearer ${token}`, ...(init?.body ? { "Content-Type": "application/json" } : {}) },
      body: init?.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
  } catch (error) {
    console.error("[instagram] sem resposta da Meta:", error instanceof Error ? error.message : error);
    throw new InstagramError("A Meta não respondeu. Confira no Instagram antes de tentar de novo.", 502);
  }
  const body = (await response.json().catch(() => ({}))) as T & GraphFailure;
  if (!response.ok || body.error) throw new InstagramError(graphMessage(body.error), 502);
  return body;
}

// ---- Segredos ----
function cipherKey() {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new InstagramError("BETTER_AUTH_SECRET não configurado no servidor.", 500);
  return createHash("sha256").update(`instagram:${secret}`).digest();
}

function encrypt(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", cipherKey(), iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

function decrypt(value: string) {
  try {
    const raw = Buffer.from(value, "base64");
    const decipher = createDecipheriv("aes-256-gcm", cipherKey(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    throw new InstagramError("Não foi possível ler o acesso salvo. Conecte a conta de novo.");
  }
}

/** Código de verificação do webhook, derivado da chave do app (nada a configurar no servidor). */
export function webhookVerifyToken() {
  const secret = process.env.META_APP_SECRET;
  return secret ? createHmac("sha256", secret).update("crm-instagram-webhook").digest("hex").slice(0, 40) : null;
}

export function validWebhookSignature(raw: string, header: string | null) {
  const secret = process.env.META_APP_SECRET;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(raw).digest();
  const received = Buffer.from(header.slice(7), "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

// ---- Conta ----
export const getAccount = () => prisma.instagramAccount.findUnique({ where: { id: ACCOUNT_ID } });
type Account = NonNullable<Awaited<ReturnType<typeof getAccount>>>;

async function requireAccount() {
  const account = await getAccount();
  if (!account) throw new InstagramError("Nenhuma conta do Instagram conectada.", 409);
  return { account, token: decrypt(account.tokenEnc) };
}

type PageRow = { id: string; name: string; access_token?: string; instagram_business_account?: { id: string; username?: string; profile_picture_url?: string } };
export type PageOption = { pageId: string; label: string };

/** Conecta a conta; com mais de uma página no token, devolve as opções para a pessoa escolher. */
export async function connectAccount(input: { token: string; pageId?: string; userName: string }): Promise<{ options: PageOption[] } | { username: string }> {
  const token = input.token.trim();
  const secret = process.env.META_APP_SECRET;
  if (!secret) throw new InstagramError("META_APP_SECRET não configurado no servidor.", 500);

  const { data: info } = await graph<{ data?: { app_id?: string; is_valid?: boolean; expires_at?: number; scopes?: string[] } }>(`debug_token?input_token=${encodeURIComponent(token)}`, token);
  if (!info?.is_valid || !info.app_id) throw new InstagramError("Token inválido. Gere um novo na Meta.");
  // Token de outro app: os avisos chegariam assinados com outra chave e seriam todos recusados.
  await graph(`debug_token?input_token=${encodeURIComponent(token)}`, `${info.app_id}|${secret}`).catch(() => {
    throw new InstagramError("Este token é de outro app. Gere pelo mesmo app da Meta que o CRM já usa no WhatsApp.");
  });
  if (info.expires_at && info.expires_at * 1000 < Date.now() + 2 * 24 * 60 * 60 * 1000) throw new InstagramError("Este token vence em poucas horas. Gere pelo usuário do sistema, com validade permanente.");
  const missing = REQUIRED_SCOPES.filter((scope) => !info.scopes?.includes(scope));
  if (missing.length) throw new InstagramError(`Faltam permissões no token: ${missing.join(", ")}.`);

  const { data: pages = [] } = await graph<{ data?: PageRow[] }>("me/accounts?limit=100&fields=id,name,access_token,instagram_business_account{id,username,profile_picture_url}", token);
  const usable = pages.filter((page) => page.access_token && page.instagram_business_account);
  if (!usable.length) throw new InstagramError("Nenhuma página com Instagram profissional neste token. Vincule o Instagram à página e dê acesso à página para o usuário do sistema.");
  const page = input.pageId ? usable.find((item) => item.id === input.pageId) : usable.length === 1 ? usable[0] : undefined;
  if (!page) return { options: usable.map((item) => ({ pageId: item.id, label: `@${item.instagram_business_account!.username ?? item.name} (${item.name})` })) };

  const instagram = page.instagram_business_account!;
  const current = await getAccount();
  if (current && current.igUserId !== instagram.id) throw new InstagramError(`@${current.username} já está conectada. Desconecte antes de trocar de conta.`, 409);

  // Sem a página inscrita no app a Meta não entrega os avisos. "messages" pede uma permissão a mais; "feed" basta.
  await graph(`${page.id}/subscribed_apps?subscribed_fields=messages,feed`, page.access_token!, { method: "POST" })
    .catch(() => graph(`${page.id}/subscribed_apps?subscribed_fields=feed`, page.access_token!, { method: "POST" }));

  const data = { igUserId: instagram.id, pageId: page.id, username: instagram.username ?? "", pictureUrl: instagram.profile_picture_url ?? null, tokenEnc: encrypt(page.access_token!), connectedByName: input.userName, lastError: null };
  await prisma.instagramAccount.upsert({ where: { id: ACCOUNT_ID }, create: { id: ACCOUNT_ID, ...data }, update: data });
  return { username: data.username };
}

/** Só esquece o acesso: conversas e comentários ficam guardados. */
export async function disconnectAccount() {
  await prisma.instagramAccount.deleteMany({ where: { id: ACCOUNT_ID } });
}

// ---- Gravação ----
const DUPLICATE_MS = 10_000;

async function saveMessage(event: InstagramMessageEvent, account: Account, source: "webhook" | "sync") {
  if (await prisma.instagramMessage.findUnique({ where: { id: event.id }, select: { id: true } })) return false;
  // Garantia caso a consulta traga a mesma mensagem com outro id.
  if (source === "sync") {
    const twin = await prisma.instagramMessage.findFirst({
      where: { threadId: event.threadId, inbound: event.inbound, text: event.text, createdAt: { gte: new Date(event.at.getTime() - DUPLICATE_MS), lte: new Date(event.at.getTime() + DUPLICATE_MS) } },
      select: { id: true },
    });
    if (twin) return false;
  }
  const preview = messagePreview(event);
  await prisma.instagramThread.createMany({ data: [{ id: event.threadId, username: event.username ?? "", preview, lastMessageAt: event.at }], skipDuplicates: true });
  const { count } = await prisma.instagramMessage.createMany({
    data: [{ id: event.id, threadId: event.threadId, inbound: event.inbound, text: event.text, attachments: event.attachments.length ? event.attachments : undefined, createdAt: event.at }],
    skipDuplicates: true,
  });
  if (!count) return false;
  await touchThread(event.threadId, event.inbound, event.at, preview, event.inbound && (source === "webhook" || event.at > account.connectedAt));
  return true;
}

/** Evento atrasado não volta a conversa no tempo. */
async function touchThread(id: string, inbound: boolean, at: Date, preview: string, countUnread: boolean) {
  await prisma.instagramThread.updateMany({ where: { id, lastMessageAt: { lte: at } }, data: { lastMessageAt: at, preview, ...(inbound ? {} : { unread: 0 }) } });
  if (inbound) await prisma.instagramThread.updateMany({ where: { id, OR: [{ lastInboundAt: null }, { lastInboundAt: { lt: at } }] }, data: { lastInboundAt: at } });
  if (countUnread) await prisma.instagramThread.update({ where: { id }, data: { unread: { increment: 1 } } });
}

async function saveComment(event: InstagramCommentEvent) {
  if (event.own) {
    // Resposta feita pela loja (aqui ou no app do Instagram): dá baixa no que foi comentado antes dela.
    if (event.parentId) {
      await prisma.instagramComment.updateMany({
        where: { OR: [{ id: event.parentId }, { parentId: event.parentId }], handledAt: null, createdAt: { lte: event.at } },
        data: { handledAt: event.at, handledByName: "Instagram", replyText: event.text },
      });
    }
    return;
  }
  const old = Date.now() - event.at.getTime() > PENDING_MAX_AGE_MS;
  await prisma.instagramComment.createMany({
    data: [{ id: event.id, mediaId: event.mediaId, parentId: event.parentId, fromId: event.fromId, username: event.username, text: event.text, hidden: event.hidden ?? false, createdAt: event.at, handledAt: old ? event.at : null }],
    skipDuplicates: true,
  });
  if (event.hidden !== undefined) await prisma.instagramComment.updateMany({ where: { id: event.id, hidden: !event.hidden }, data: { hidden: event.hidden } });
}

type RawMedia = { id: string; caption?: string; permalink?: string; media_type?: string; media_url?: string; thumbnail_url?: string; timestamp?: string; comments?: { data?: RawComment[] } };
const MEDIA_FIELDS = "id,caption,permalink,media_type,media_url,thumbnail_url,timestamp";

async function saveMedia(media: RawMedia) {
  const data = {
    caption: media.caption ?? "", permalink: media.permalink ?? null,
    imageUrl: media.thumbnail_url ?? (media.media_type === "VIDEO" ? null : media.media_url ?? null),
    createdAt: media.timestamp ? new Date(media.timestamp) : null,
  };
  await prisma.instagramMedia.upsert({ where: { id: media.id }, create: { id: media.id, ...data }, update: data });
}

/** Nome e foto de quem mandou direct; falha aqui não atrapalha a conversa. */
async function refreshProfile(threadId: string, token: string) {
  const thread = await prisma.instagramThread.findUnique({ where: { id: threadId }, select: { profileAt: true } });
  if (!thread || (thread.profileAt && Date.now() - thread.profileAt.getTime() < PROFILE_TTL_MS)) return;
  const profile = await graph<{ name?: string; username?: string; profile_pic?: string }>(`${threadId}?fields=name,username,profile_pic`, token).catch(() => null);
  await prisma.instagramThread.update({
    where: { id: threadId },
    data: { profileAt: new Date(), ...(profile?.username ? { username: profile.username } : {}), ...(profile?.name ? { name: profile.name } : {}), ...(profile?.profile_pic ? { pictureUrl: profile.profile_pic } : {}) },
  });
}

/** Grava os eventos do webhook. Repetir o mesmo evento não duplica nada (a Meta reenvia em caso de erro). */
export async function applyEvents(events: InstagramEvent[], account: Account) {
  for (const event of events) {
    if (event.kind === "message") await saveMessage(event, account, "webhook");
    else if (event.kind === "comment") await saveComment(event);
    else await prisma.instagramMessage.updateMany({ where: { id: event.id }, data: { deleted: true, text: "", attachments: [] } });
  }
  await prisma.instagramAccount.updateMany({ where: { id: ACCOUNT_ID }, data: { lastWebhookAt: new Date() } });
}

/** Complementos do webhook que dependem da Meta (perfil e post); rodam depois da resposta. */
export async function enrichEvents(events: InstagramEvent[], account: Account) {
  const token = decrypt(account.tokenEnc);
  for (const threadId of new Set(events.flatMap((event) => (event.kind === "message" ? [event.threadId] : [])))) await refreshProfile(threadId, token);
  for (const mediaId of new Set(events.flatMap((event) => (event.kind === "comment" ? [event.mediaId] : [])))) {
    if (await prisma.instagramMedia.findUnique({ where: { id: mediaId }, select: { id: true } })) continue;
    await saveMedia(await graph<RawMedia>(`${mediaId}?fields=${MEDIA_FIELDS}`, token));
  }
}

// ---- Consulta periódica (cobre aviso perdido e a primeira carga) ----
export async function syncInstagram(): Promise<{ error: string | null } | null> {
  const account = await getAccount();
  if (!account) return null;
  const errors: string[] = [];
  const attempt = async (label: string, run: (token: string) => Promise<void>) => {
    try {
      await run(decrypt(account.tokenEnc));
    } catch (error) {
      if (!(error instanceof InstagramError)) console.error(`[instagram] ${label}:`, error);
      errors.push(`${label}: ${error instanceof InstagramError ? error.message : "falha ao gravar"}`);
    }
  };
  await attempt("Comentários", async (token) => {
    const fields = "id,text,timestamp,username,from,hidden";
    const { data = [] } = await graph<{ data?: RawMedia[] }>(`${account.igUserId}/media?limit=20&fields=${MEDIA_FIELDS},comments.limit(50){${fields},replies.limit(50){${fields}}}`, token);
    for (const media of data) {
      await saveMedia(media);
      for (const event of parseMediaComments(media.id, media.comments?.data ?? [], account)) await saveComment(event);
    }
  });
  await attempt("Directs", async (token) => {
    const { data = [] } = await graph<{ data?: RawConversation[] }>(`${account.pageId}/conversations?platform=instagram&limit=20&fields=id,participants,messages.limit(20){id,created_time,from,message,attachments}`, token);
    for (const conversation of data) {
      const events = parseConversation(conversation, account);
      let added = false;
      for (const event of events) added = (await saveMessage(event, account, "sync")) || added;
      if (added) await refreshProfile(events[0].threadId, token);
    }
  });
  const error = errors.length ? errors.join(" ") : null;
  await prisma.instagramAccount.updateMany({ where: { id: ACCOUNT_ID }, data: { lastSyncAt: new Date(), lastError: error } });
  return { error };
}

// ---- Ações da equipe ----
function checkDirectText(text: string) {
  if (!text) throw new InstagramError("Escreva a mensagem.");
  if (byteLength(text) > DIRECT_MAX_BYTES) throw new InstagramError("Mensagem longa demais para o direct. Divida em duas.");
}

export async function sendDirect(threadId: string, rawText: string, userName: string) {
  const text = rawText.trim();
  checkDirectText(text);
  const { account, token } = await requireAccount();
  const thread = await prisma.instagramThread.findUnique({ where: { id: threadId } });
  if (!thread) throw new InstagramError("Conversa não encontrada.", 404);
  if (!thread.lastInboundAt || !insideWindow(thread.lastInboundAt)) throw new InstagramError("Passaram 24 h da última mensagem do cliente: o Instagram só libera a resposta quando ele escrever de novo.", 409);
  const sent = await graph<{ message_id: string }>(`${account.pageId}/messages`, token, { method: "POST", body: { recipient: { id: threadId }, message: { text } } });
  const at = new Date();
  // O eco do webhook pode chegar antes: nesse caso só completa quem enviou.
  await prisma.instagramMessage.upsert({ where: { id: sent.message_id }, create: { id: sent.message_id, threadId, inbound: false, text, sentByName: userName, createdAt: at }, update: { sentByName: userName } });
  await touchThread(threadId, false, at, text.slice(0, 160), false);
}

async function findComment(id: string) {
  const comment = await prisma.instagramComment.findUnique({ where: { id } });
  if (!comment) throw new InstagramError("Comentário não encontrado.", 404);
  return comment;
}

export async function replyComment(id: string, rawText: string, userName: string) {
  const text = rawText.trim();
  if (!text) throw new InstagramError("Escreva a resposta.");
  if (text.length > 2200) throw new InstagramError("Resposta longa demais.");
  const comment = await findComment(id);
  if (comment.hidden) throw new InstagramError("Comentário oculto não pode ser respondido em público. Mostre de novo ou responda no direct.", 409);
  const { token } = await requireAccount();
  // O Instagram só tem um nível de resposta: em resposta de resposta, a menção mostra com quem se fala.
  const message = comment.parentId && comment.username && !text.includes(`@${comment.username}`) ? `@${comment.username} ${text}` : text;
  await graph(`${comment.parentId ?? id}/replies`, token, { method: "POST", body: { message } });
  await prisma.instagramComment.update({ where: { id }, data: { replyText: message, handledAt: new Date(), handledByName: userName } });
}

export async function privateReplyComment(id: string, rawText: string, userName: string) {
  const text = rawText.trim();
  checkDirectText(text);
  const comment = await findComment(id);
  if (comment.privateReplyText) throw new InstagramError("Este comentário já recebeu resposta no direct (o Instagram permite uma).", 409);
  if (Date.now() - comment.createdAt.getTime() > PRIVATE_REPLY_MS) throw new InstagramError("O Instagram só permite responder no direct até 7 dias depois do comentário.", 409);
  const { account, token } = await requireAccount();
  const sent = await graph<{ recipient_id?: string; message_id?: string }>(`${account.pageId}/messages`, token, { method: "POST", body: { recipient: { comment_id: id }, message: { text } } });
  const at = new Date();
  await prisma.instagramComment.update({ where: { id }, data: { privateReplyText: text, handledAt: at, handledByName: userName } });
  if (!sent.recipient_id || !sent.message_id) return;
  await prisma.instagramThread.createMany({ data: [{ id: sent.recipient_id, username: comment.username, preview: text.slice(0, 160), lastMessageAt: at }], skipDuplicates: true });
  await prisma.instagramMessage.upsert({ where: { id: sent.message_id }, create: { id: sent.message_id, threadId: sent.recipient_id, inbound: false, text, sentByName: userName, createdAt: at }, update: { sentByName: userName } });
  await touchThread(sent.recipient_id, false, at, text.slice(0, 160), false);
}

export async function setCommentHidden(id: string, hidden: boolean) {
  await findComment(id);
  const { token } = await requireAccount();
  await graph(`${id}?hide=${hidden}`, token, { method: "POST" });
  await prisma.instagramComment.update({ where: { id }, data: { hidden } });
}

export async function setCommentHandled(id: string, handled: boolean, userName: string) {
  await findComment(id);
  await prisma.instagramComment.update({ where: { id }, data: { handledAt: handled ? new Date() : null, handledByName: handled ? userName : null } });
}

/** Resposta padrão das rotas para erros desta integração. */
export function instagramFailure(error: unknown) {
  if (error instanceof InstagramError) return Response.json({ error: error.message }, { status: error.status });
  console.error("[instagram]", error);
  return Response.json({ error: "Não foi possível concluir agora." }, { status: 500 });
}
