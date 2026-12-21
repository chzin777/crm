/**
 * Meta WhatsApp Cloud API client
 * Replaces Evolution API with official WhatsApp Business integration.
 *
 * Credentials (test environment):
 *   META_WHATSAPP_PHONE_NUMBER_ID  – Phone number ID from Meta Business Suite
 *   META_WHATSAPP_ACCESS_TOKEN     – Permanent or temporary access token
 *   META_WHATSAPP_ACCOUNT_ID       – WhatsApp Business Account ID
 */

import { request } from "node:https";
import { isMetaSampleTemplate } from "@/lib/meta-sample-templates";
import { getDefaultAutoSelectFamilyAttemptTimeout, setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { connect, type TLSSocket } from "node:tls";

// O Node tenta IPv6 e IPv4 e desiste de cada endereço em 250 ms; a rota do servidor até a Meta às vezes leva
// ~2 s para abrir, e a chamada falhava com ETIMEDOUT em menos de 1 s. 2,5 s por endereço evita o falso erro.
if (getDefaultAutoSelectFamilyAttemptTimeout() < 2_500) setDefaultAutoSelectFamilyAttemptTimeout(2_500);
import { interactiveListPayload, type InteractiveShowcase } from "@/lib/ai/interactive-showcase";
import { isInstagramAddress } from "@/lib/chat/phone";
import { sendWhatsAppTypingIndicator, WHATSAPP_GRAPH_API } from "@/lib/chat/typing";

const GRAPH_API = WHATSAPP_GRAPH_API;

/**
 * Certificados que o FortiGate (emissor FGT91GTK23002401) apresenta para *.fbsbx.com ao inspecionar o tráfego, sem enviar a CA.
 * O firewall troca o certificado quando o da Meta renova; o atual vence em 18/11/2026.
 * Novo valor sem novo deploy: META_MEDIA_CERT_FINGERPRINTS no .env (separados por vírgula). O valor a usar aparece
 * no log "Certificado de mídia não reconhecido (...)".
 * Remover quando lookaside.fbsbx.com entrar na exceção de inspeção SSL do firewall.
 */
const INSPECTED_MEDIA_FINGERPRINTS = new Set([
  "6B:AE:C7:95:86:61:F9:60:91:02:E9:D4:8F:D2:D6:68:01:7C:01:10:A0:15:D5:CE:06:5B:35:D8:4D:28:4C:FD",
  "39:B7:52:85:A6:CA:37:09:7F:40:CF:E6:31:6D:98:56:BA:EC:EB:CF:BB:AC:C8:74:C5:C5:E9:E3:E9:CC:9D:31",
  ...(process.env.META_MEDIA_CERT_FINGERPRINTS ?? "").split(",").map((value) => value.trim().toUpperCase()).filter(Boolean),
]);
const MEDIA_TIMEOUT_MS = 20_000;

/** A página de bloqueio do FortiGate chega como 403 em HTML; sem isso o log só mostra "403". */
function mediaDownloadError(status: number | undefined, body: string) {
  if (/FortiGuard|Web Filter Violation/i.test(body)) {
    return new Error(
      `Download de mídia bloqueado pelo filtro web do FortiGate (${status}, categoria Social Networking). ` +
      "Libere lookaside.fbsbx.com no Web Filter do firewall.",
    );
  }
  return new Error(`Falha ao baixar mídia (${status}).`);
}
const CHAIN_ERRORS = new Set([
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
]);

const isChainError = (error: unknown) => CHAIN_ERRORS.has((error as { cause?: { code?: string } }).cause?.code ?? "");

const isMediaHost = (url: URL) => url.protocol === "https:" && (url.hostname === "fbsbx.com" || url.hostname.endsWith(".fbsbx.com"));

/** Só devolve o socket depois de conferir a fingerprint: nenhum byte HTTP, nem o token, sai antes disso. */
function pinnedMediaSocket(host: string) {
  return new Promise<TLSSocket>((resolve, reject) => {
    const socket = connect({ host, port: 443, servername: host, rejectUnauthorized: false });
    socket.setTimeout(MEDIA_TIMEOUT_MS, () => socket.destroy(new Error("Tempo esgotado ao baixar mídia.")));
    socket.once("error", reject);
    socket.once("secureConnect", () => {
      const { fingerprint256, issuer, valid_to } = socket.getPeerCertificate();
      if (!INSPECTED_MEDIA_FINGERPRINTS.has(fingerprint256)) {
        socket.destroy();
        reject(new Error(
          `Certificado de mídia não reconhecido (${fingerprint256}; emissor ${issuer?.CN ?? "?"}; vence ${valid_to}). ` +
          "Se o emissor for o FortiGate, adicione o valor em META_MEDIA_CERT_FINGERPRINTS.",
        ));
        return;
      }
      socket.off("error", reject);
      resolve(socket);
    });
  });
}

async function downloadPinnedMedia(url: URL, accessToken: string | null, maxBytes: number) {
  const socket = await pinnedMediaSocket(url.hostname);
  return new Promise<{ buffer: Buffer; contentType: string | undefined }>((resolve, reject) => {
    // Sem a opção agent: com qualquer agent o Node ignora createConnection e abre outra conexão.
    const outgoing = request(url, { createConnection: () => socket, headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} }, (response) => {
      if (response.statusCode !== 200) {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          if (body.length < 65_536) body += chunk;
        });
        response.on("error", () => reject(mediaDownloadError(response.statusCode, body)));
        response.on("end", () => {
          socket.destroy();
          reject(mediaDownloadError(response.statusCode, body));
        });
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) outgoing.destroy(new Error("Mídia acima do limite."));
        else chunks.push(chunk);
      });
      response.on("error", reject);
      response.on("end", () => {
        socket.destroy();
        resolve({ buffer: Buffer.concat(chunks), contentType: response.headers["content-type"] });
      });
    });
    outgoing.on("error", reject);
    outgoing.end();
  });
}

function getConfig() {
  const phoneNumberId = process.env.META_WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = process.env.META_WHATSAPP_ACCESS_TOKEN;
  const accountId = process.env.META_WHATSAPP_ACCOUNT_ID;

  if (!phoneNumberId || !accessToken) {
    throw new Error(
      "Meta WhatsApp API não configurada. Defina META_WHATSAPP_PHONE_NUMBER_ID e META_WHATSAPP_ACCESS_TOKEN no .env.",
    );
  }

  return { phoneNumberId, accessToken, accountId };
}

// ETIMEDOUT aqui vem da abertura da conexão (o fetch usa UND_ERR_*_TIMEOUT para respostas lentas): nada chegou à Meta.
const CONNECT_ERRORS = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH", "ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT"]);
const CONNECT_RETRY_MS = [1_000, 3_000];

/** Falha em que a conexão nem abriu: reenviar depois não duplica a mensagem. */
export const isConnectFailure = (reason: string | null) => !!reason && [...CONNECT_ERRORS].some((code) => reason.includes(`(${code})`));

/** O fetch do Node esconde o motivo em `cause`; sem ele o log não diz se foi DNS, firewall ou tempo esgotado. */
function networkCause(error: unknown) {
  // Tempo esgotado pelo AbortSignal.timeout: o fetch lança TimeoutError sem `cause`.
  // A Meta pode ter recebido o pedido: não é falha de conexão (graph não repete sozinho).
  if (error instanceof Error && error.name === "TimeoutError") return "TIMEOUT";
  const cause = error instanceof Error ? (error.cause as { code?: string; message?: string } | undefined) : undefined;
  return cause?.code ?? cause?.message ?? (error instanceof Error ? error.message : "erro desconhecido");
}

/** Tempo máximo de cada chamada à Graph API: sem ele, uma conexão presa travava o disparo inteiro. */
export const GRAPH_TIMEOUT_MS = 15_000;

/** A Graph API não respondeu (DNS, conexão recusada/derrubada, tempo esgotado): `cause` = código do erro de rede. */
export class MetaNetworkError extends Error {
  constructor(message: string, public cause: string) {
    super(message);
    this.name = "MetaNetworkError";
  }
}

/** Número que nem chega à Meta (menos de 10 dígitos): falha só daquele contato, nunca de conexão. */
export class InvalidPhoneError extends Error {
  constructor(message = "Telefone inválido.") {
    super(message);
    this.name = "InvalidPhoneError";
  }
}

async function graph<T>(path: string, init?: RequestInit): Promise<T> {
  const { accessToken } = getConfig();
  const url = `${GRAPH_API}${path}`;

  let response: Response | undefined;
  for (let attempt = 0; !response; attempt += 1) {
    try {
      response = await fetch(url, {
        ...init,
        signal: init?.signal ?? AbortSignal.timeout(GRAPH_TIMEOUT_MS),
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          ...init?.headers,
        },
      });
    } catch (error) {
      const cause = networkCause(error);
      // Só repete quando a conexão nem abriu: a Meta não recebeu nada, então não há envio em dobro.
      if (CONNECT_ERRORS.has(cause) && attempt < CONNECT_RETRY_MS.length) {
        console.warn(`[meta] sem conexão com a Graph API (${cause}), nova tentativa ${attempt + 1} de ${CONNECT_RETRY_MS.length}: ${path}`);
        await new Promise((resolve) => setTimeout(resolve, CONNECT_RETRY_MS[attempt]));
        continue;
      }
      console.error(`[meta] falha de rede na Graph API (${cause}) após ${attempt + 1} tentativa(s): ${path}`);
      throw new MetaNetworkError(`Não foi possível conectar à Meta WhatsApp API (${cause}). Verifique sua conexão.`, cause);
    }
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) {
    const errorMsg = body?.error?.message ?? body?.error?.error_user_msg ?? JSON.stringify(body?.error ?? body);
    const code = Number(body?.error?.code);
    console.error(`[meta] Graph API respondeu ${response.status} em ${path}: código ${body?.error?.code ?? "?"}, subcódigo ${body?.error?.error_subcode ?? "?"} - ${errorMsg}`);
    // error_user_msg é a explicação em português da Meta (ex.: "Os modelos de amostra não podem ser editados ou excluídos.").
    const userMsg = typeof body?.error?.error_user_msg === "string" && body.error.error_user_msg !== errorMsg ? body.error.error_user_msg : "";
    throw new MetaApiError(`Meta WhatsApp API: ${errorMsg}${userMsg ? ` — ${userMsg}` : ""}`, Number.isFinite(code) ? code : undefined, response.status, body?.error);
  }

  return body as T;
}

export class MetaApiError extends Error {
  constructor(message: string, public code?: number, public httpStatus?: number, public details?: unknown) {
    super(message);
    this.name = "MetaApiError";
  }
}

/**
 * Normalize phone to E.164 format without the + prefix.
 * Meta API expects numbers like "5511999999999".
 */
export function normalizePhone(phone: string): string {
  // Conversa do Instagram não tem número: nunca vira envio de WhatsApp para um telefone que não existe.
  if (isInstagramAddress(phone)) throw new InvalidPhoneError("Esta conversa é do Instagram e não tem WhatsApp.");
  let digits = phone.replace(/\D/g, "");
  // "00 353..." (discagem internacional) e "0 62 9..." (DDD com zero) perdem o zero.
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length < 10) throw new InvalidPhoneError();
  if (digits.startsWith("55") && digits.length >= 12) return digits;
  // "+" explícito: o código do país já está no número (ex.: +1 415..., 11 dígitos como um celular brasileiro).
  if (phone.trim().startsWith("+")) return digits;
  // 11 dígitos sem o 9 de celular depois do DDD não existe no Brasil: é wa_id de EUA/Canadá (1 + 10 dígitos, ex.:
  // 17327918400). Antes ganhava "55" na frente e a Meta respondia 131026 para a IA e para a equipe.
  if (digits.length === 11 && digits[2] !== "9") return digits;
  // DDD + número (10 ou 11 dígitos) é brasileiro: ganha o 55.
  if (digits.length <= 11) return `55${digits}`;
  // Já tem código de país (wa_id de outro país, ex.: Irlanda 353...): vai como veio. Antes ganhava "55" na frente
  // e a Meta respondia 131026 (número brasileiro inexistente) para a IA e para a equipe.
  return digits;
}

/**
 * Número da empresa que responde ao cliente: o mesmo pelo qual ele escreveu por último (a janela de 24h da
 * Meta é por número). Sem registro, ou se a consulta falhar, sai pelo número principal.
 */
async function senderFor(phone: string) {
  const { phoneNumberId } = getConfig();
  try {
    const { channelForPhone } = await import("@/lib/chat/channel");
    return (await channelForPhone(phone)) ?? phoneNumberId;
  } catch {
    return phoneNumberId;
  }
}

/** Número da empresa que recebeu a mensagem (confirmação de leitura e "digitando..."). */
async function receiverOf(messageId: string) {
  const { phoneNumberId } = getConfig();
  try {
    const { channelForMessage } = await import("@/lib/chat/channel");
    return (await channelForMessage(messageId)) ?? phoneNumberId;
  } catch {
    return phoneNumberId;
  }
}

/**
 * Send a text message via Meta WhatsApp Cloud API.
 */
export async function sendText(phone: string, text: string, replyToId?: string) {
  const phoneNumberId = await senderFor(phone);
  const to = normalizePhone(phone);

  return graph<{ messages: { id: string }[] }>(`/${phoneNumberId}/messages`, {
    method: "POST",
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      ...(replyToId ? { context: { message_id: replyToId } } : {}),
      type: "text",
      text: { preview_url: false, body: text },
    }),
  });
}

/** Localização nativa (pin no mapa do WhatsApp). */
export async function sendLocation(phone: string, location: { latitude: number; longitude: number; name: string; address: string }) {
  const phoneNumberId = await senderFor(phone);
  return graph<{ messages: { id: string }[] }>(`/${phoneNumberId}/messages`, {
    method: "POST",
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: normalizePhone(phone), type: "location", location }),
  });
}

/** Lista interativa: comporta mais opções que os botões, limitados a 3 pela Meta. */
export async function sendList(phone: string, list: { header?: string; body: string; footer?: string; button: string; rows: { id: string; title: string; description?: string }[] }) {
  const phoneNumberId = await senderFor(phone);

  return graph<{ messages: { id: string }[] }>(`/${phoneNumberId}/messages`, {
    method: "POST",
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: normalizePhone(phone),
      type: "interactive",
      interactive: {
        type: "list",
        ...(list.header ? { header: { type: "text", text: list.header } } : {}),
        body: { text: list.body },
        ...(list.footer ? { footer: { text: list.footer } } : {}),
        action: { button: list.button, sections: [{ rows: list.rows }] },
      },
    }),
  });
}

/** Vitrine como Lista Interativa nativa (limites da Meta aplicados em interactiveListPayload para não tomar HTTP 400). */
export async function sendWhatsAppInteractiveList(phone: string, list: InteractiveShowcase) {
  const phoneNumberId = await senderFor(phone);
  return graph<{ messages: { id: string }[] }>(`/${phoneNumberId}/messages`, {
    method: "POST",
    body: JSON.stringify(interactiveListPayload(normalizePhone(phone), list)),
  });
}

/** Baixa a mídia recebida: o evento traz só o id; a URL exige o mesmo Bearer e expira em minutos. */
export async function downloadMedia(mediaId: string, maxBytes: number) {
  const { accessToken } = getConfig();
  const info = await graph<{ url: string; mime_type?: string; file_size?: number }>(`/${mediaId}`);
  if (info.file_size && info.file_size > maxBytes) throw new Error("Mídia acima do limite.");
  const url = new URL(info.url);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" }).catch((error: unknown) => {
    if (isChainError(error) && isMediaHost(url)) return null;
    throw error;
  });
  if (!response) {
    const { buffer, contentType } = await downloadPinnedMedia(url, accessToken, maxBytes);
    return { buffer, mime: info.mime_type ?? contentType ?? "application/octet-stream" };
  }
  if (!response.ok) throw mediaDownloadError(response.status, await response.text().catch(() => ""));
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > maxBytes) throw new Error("Mídia acima do limite.");
  return { buffer, mime: info.mime_type ?? response.headers.get("content-type") ?? "application/octet-stream" };
}

/** Mídia de direct: a Meta manda o endereço pronto (sem token) na CDN dela. Outros endereços não são baixados. */
export async function downloadPublicMedia(address: string, maxBytes: number) {
  const url = new URL(address);
  if (!isMediaHost(url) && !(url.protocol === "https:" && /\.(fbcdn\.net|cdninstagram\.com)$/.test(url.hostname))) throw new Error("Endereço de mídia fora da Meta.");
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(MEDIA_TIMEOUT_MS) }).catch((error: unknown) => {
    if (isChainError(error) && isMediaHost(url)) return null;
    throw error;
  });
  if (!response) {
    const { buffer, contentType } = await downloadPinnedMedia(url, null, maxBytes);
    return { buffer, mime: contentType ?? "application/octet-stream" };
  }
  if (!response.ok) throw mediaDownloadError(response.status, await response.text().catch(() => ""));
  if (Number(response.headers.get("content-length")) > maxBytes) throw new Error("Mídia acima do limite.");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > maxBytes) throw new Error("Mídia acima do limite.");
  return { buffer, mime: response.headers.get("content-type") ?? "application/octet-stream" };
}

/**
 * Upload media to Meta's servers and return the media ID.
 * Required before sending media messages.
 */
export async function uploadMedia(file: { mimetype: string; fileName: string; base64?: string; url?: string }, senderId?: string): Promise<string> {
  const config = getConfig();
  const accessToken = config.accessToken;
  // A mídia é enviada pelo mesmo número que vai mandar a mensagem.
  const phoneNumberId = senderId ?? config.phoneNumberId;

  // If we have a URL, download it first to get a buffer
  let buffer: Buffer;
  if (file.url) {
    const response = await fetch(file.url);
    if (!response.ok) throw new Error(`Falha ao baixar mídia de ${file.url}`);
    buffer = Buffer.from(await response.arrayBuffer());
  } else if (file.base64) {
    buffer = Buffer.from(file.base64, "base64");
  } else {
    throw new Error("Arquivo sem base64 ou URL.");
  }

  // Build multipart form data for Meta upload endpoint
  const formData = new FormData();
  const blob = new Blob([new Uint8Array(buffer)], { type: file.mimetype });
  formData.append("file", blob, file.fileName);
  formData.append("messaging_product", "whatsapp");
  formData.append("type", file.mimetype);

  const response = await fetch(`${GRAPH_API}/${phoneNumberId}/media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: formData,
  });

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const errorMsg = body?.error?.message ?? JSON.stringify(body?.error ?? body);
    throw new Error(`Meta WhatsApp API (upload): ${errorMsg}`);
  }

  return (body as { id: string }).id;
}

/**
 * Send a media message (image, video, document) via Meta WhatsApp Cloud API.
 */
export async function sendMedia(
  phone: string,
  file: { mimetype: string; fileName: string; base64?: string; url?: string },
  caption?: string,
  options: { asDocument?: boolean; replyToId?: string } = {},
) {
  const phoneNumberId = await senderFor(phone);
  const to = normalizePhone(phone);

  // Upload media first
  const mediaId = await uploadMedia(file, phoneNumberId);
  if (file.mimetype.startsWith("audio/")) console.log(`[whatsapp/media] áudio enviado à Meta: mime=${file.mimetype} media_id=${mediaId}`);

  // Determine media type
  let type: string;
  let payload: Record<string, unknown>;

  if (!options.asDocument && file.mimetype.startsWith("image/")) {
    type = "image";
    payload = { image: { id: mediaId, ...(caption ? { caption } : {}) } };
  } else if (!options.asDocument && file.mimetype.startsWith("video/")) {
    type = "video";
    payload = { video: { id: mediaId, ...(caption ? { caption } : {}) } };
  } else if (!options.asDocument && file.mimetype.startsWith("audio/")) {
    // Áudio não aceita legenda; ogg/opus segue como mensagem de voz, com a barra de reprodução nativa.
    type = "audio";
    payload = { audio: { id: mediaId, ...(file.mimetype === "audio/ogg" ? { voice: true } : {}) } };
  } else {
    type = "document";
    payload = {
      document: {
        id: mediaId,
        filename: file.fileName,
        ...(caption ? { caption } : {}),
      },
    };
  }

  return graph<{ messages: { id: string }[] }>(`/${phoneNumberId}/messages`, {
    method: "POST",
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      ...(options.replyToId ? { context: { message_id: options.replyToId } } : {}),
      type,
      ...payload,
    }),
  });
}

/** "digitando..." no WhatsApp do cliente (marca como lida). Nunca lança erro: falha vira aviso no log. */
export async function sendTypingIndicator(messageId: string | null | undefined) {
  if (!messageId) return false;
  try {
    const { accessToken } = getConfig();
    return await sendWhatsAppTypingIndicator({ phoneNumberId: await receiverOf(messageId), accessToken, messageId });
  } catch (error) {
    console.warn(`[meta] digitando... sem configuração: ${error instanceof Error ? error.message : error}`);
    return false;
  }
}

/** Confirma a leitura da mensagem recebida (tiques azuis no celular do cliente). */
export async function markMessageRead(messageId: string) {
  const phoneNumberId = await receiverOf(messageId);
  return graph<{ success: boolean }>(`/${phoneNumberId}/messages`, {
    method: "POST",
    body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: messageId }),
  });
}

export type TemplateButton = {
  type: "QUICK_REPLY" | "URL" | "PHONE_NUMBER";
  text: string;
  url?: string;
  phone_number?: string;
};

export type WhatsAppTemplate = {
  headerImageUrl: string | null;
  buttons: TemplateButton[];
  id: string;
  name: string;
  status: string;
  category: string;
  language: string;
  body: string;
  footer: string;
  headerFormat: string | null;
  headerText: string;
  examples: string[];
  rejectedReason?: string;
  /** Categoria pedida na criação quando a Meta reclassificou o modelo (ex.: pedido Utilidade, aprovado como Marketing). */
  previousCategory?: string;
};

type TemplateComponent = { type: string; format?: string; text?: string; buttons?: TemplateButton[]; example?: { header_handle?: string[]; body_text?: string[][] } };

function getAccountId() {
  const { accountId } = getConfig();
  if (!accountId) throw new Error("META_WHATSAPP_ACCOUNT_ID não configurado no .env.");
  return accountId;
}

export async function listTemplates(): Promise<WhatsAppTemplate[]> {
  const accountId = getAccountId();
  type Page = {
    data: { id: string; name: string; status: string; category: string; previous_category?: string; language: string; rejected_reason?: string; library_template_name?: string; components?: TemplateComponent[] }[];
    paging?: { cursors?: { after?: string }; next?: string };
  };
  // A Meta devolve no máximo 100 por página: segue o cursor (até 10 páginas) para não perder modelos — sem eles a
  // categoria some e o Gasto das campanhas saía R$ 0,00.
  const base = `/${accountId}/message_templates?limit=100&fields=name,status,category,previous_category,language,components,rejected_reason,library_template_name`;
  const items: Page["data"] = [];
  let after: string | undefined;
  for (let page = 0; page < 10; page += 1) {
    const result: Page = await graph<Page>(after ? `${base}&after=${encodeURIComponent(after)}` : base);
    items.push(...result.data);
    after = result.paging?.next ? result.paging.cursors?.after : undefined;
    if (!after) break;
  }
  const data = { data: items };
  // Amostras da Meta (hello_world, sample_*, biblioteca) nunca chegam às telas: só os modelos da empresa.
  return data.data.filter((item) => !isMetaSampleTemplate(item) && !["DELETED", "PENDING_DELETION"].includes(item.status)).map((item) => ({
    id: item.id,
    name: item.name,
    status: item.status,
    category: item.category,
    language: item.language,
    body: item.components?.find((component) => component.type === "BODY")?.text ?? "",
    footer: item.components?.find((component) => component.type === "FOOTER")?.text ?? "",
    headerImageUrl: item.components?.find((component) => component.type === "HEADER" && component.format === "IMAGE")?.example?.header_handle?.[0] ?? null,
    buttons: item.components?.find((component) => component.type === "BUTTONS")?.buttons ?? [],
    headerFormat: item.components?.find((component) => component.type === "HEADER")?.format ?? null,
    headerText: item.components?.find((component) => component.type === "HEADER")?.text ?? "",
    examples: item.components?.find((component) => component.type === "BODY")?.example?.body_text?.[0] ?? [],
    rejectedReason: item.rejected_reason && item.rejected_reason !== "NONE" ? item.rejected_reason : undefined,
    previousCategory: item.previous_category && item.previous_category !== item.category ? item.previous_category : undefined,
  }));
}

// Resumable Upload API: gera o "header_handle" exigido para exemplo de mídia no cabeçalho do modelo.
async function uploadTemplateSample(file: { mimetype: string; fileName: string; buffer: Buffer }): Promise<string> {
  const { accessToken } = getConfig();
  const debug = await graph<{ data?: { app_id?: string } }>(`/debug_token?input_token=${encodeURIComponent(accessToken)}`);
  const appId = debug.data?.app_id;
  if (!appId) throw new Error("Não foi possível identificar o app da Meta para enviar a imagem de exemplo.");

  const session = await graph<{ id: string }>(
    `/${appId}/uploads?file_length=${file.buffer.length}&file_type=${encodeURIComponent(file.mimetype)}&file_name=${encodeURIComponent(file.fileName)}`,
    { method: "POST" },
  );

  const response = await fetch(`${GRAPH_API}/${session.id}`, {
    method: "POST",
    headers: { Authorization: `OAuth ${accessToken}`, file_offset: "0" },
    body: new Uint8Array(file.buffer),
  });
  const body = (await response.json().catch(() => null)) as { h?: string; error?: { message?: string } } | null;
  if (!response.ok || !body?.h) {
    throw new Error(`Meta WhatsApp API (upload do exemplo): ${body?.error?.message ?? "falha no envio da imagem"}`);
  }
  return body.h;
}

export type TemplateHeaderImage = { mimetype: string; fileName: string; buffer: Buffer };

export type TemplateContent = {
  body: string;
  examples: string[];
  footer?: string;
  buttons?: TemplateButton[];
  headerImage?: TemplateHeaderImage;
  headerText?: string;
};

/** A Meta não aceita de volta a URL da imagem: para manter a atual, ela precisa ser enviada de novo. */
export async function downloadTemplateImage(url: string): Promise<TemplateHeaderImage> {
  const response = await fetch(url, { cache: "no-store" }).catch(() => null);
  if (!response?.ok) throw new Error("Não foi possível recuperar a imagem atual do modelo. Selecione a imagem novamente.");
  const type = response.headers.get("content-type")?.split(";")[0] ?? "";
  const mimetype = type === "image/png" ? "image/png" : "image/jpeg";
  return { mimetype, fileName: mimetype === "image/png" ? "modelo.png" : "modelo.jpg", buffer: Buffer.from(await response.arrayBuffer()) };
}

async function buildTemplateComponents(input: TemplateContent) {
  const components: Record<string, unknown>[] = [];
  if (input.headerImage) {
    const handle = await uploadTemplateSample(input.headerImage);
    components.push({ type: "HEADER", format: "IMAGE", example: { header_handle: [handle] } });
  } else if (input.headerText) {
    components.push({ type: "HEADER", format: "TEXT", text: input.headerText });
  }
  const body: { type: "BODY"; text: string; example?: { body_text: string[][] } } = { type: "BODY", text: input.body };
  if (input.examples.length > 0) body.example = { body_text: [input.examples] };
  components.push(body);
  if (input.footer) components.push({ type: "FOOTER", text: input.footer });
  if (input.buttons && input.buttons.length > 0) components.push({ type: "BUTTONS", buttons: input.buttons });
  return components;
}

export async function createTemplate(input: TemplateContent & { name: string; language: string; category: "UTILITY" | "MARKETING" }) {
  const accountId = getAccountId();
  const components = await buildTemplateComponents(input);
  return graph<{ id: string; status: string; category: string }>(`/${accountId}/message_templates`, {
    method: "POST",
    body: JSON.stringify({ name: input.name, language: input.language, category: input.category, components }),
  });
}

/**
 * Nome e idioma continuam os mesmos; a Meta revisa o conteúdo novo. A categoria só muda em modelo não aprovado
 * (rejeitado ou pausado): a Meta não aceita trocar a categoria de um modelo aprovado.
 */
export async function editTemplate(id: string, input: TemplateContent & { category?: "UTILITY" | "MARKETING" }) {
  const components = await buildTemplateComponents(input);
  return graph<{ success: boolean; category?: string }>(`/${id}`, { method: "POST", body: JSON.stringify(input.category ? { category: input.category, components } : { components }) });
}

/** Consulta direta por nome: a listagem geral para em 100 modelos. */
export async function findTemplate(id: string, name: string) {
  const accountId = getAccountId();
  const found = await graph<{ data: { id: string; status: string; rejected_reason?: string }[] }>(`/${accountId}/message_templates?name=${encodeURIComponent(name)}&fields=id,status,rejected_reason&limit=100`);
  const item = found.data.find((template) => template.id === id && !["DELETED", "PENDING_DELETION"].includes(template.status));
  return item ? { ...item, rejectedReason: item.rejected_reason && item.rejected_reason !== "NONE" ? item.rejected_reason : undefined } : null;
}

/**
 * Com hsm_id a Meta apaga só este idioma; só com o nome, apagaria todos.
 * Ler modelos não exige a atribuição da conta ao usuário do sistema; apagar exige.
 */
export async function deleteTemplate(id: string, name: string) {
  const accountId = getAccountId();
  const path = `/${accountId}/message_templates?hsm_id=${encodeURIComponent(id)}&name=${encodeURIComponent(name)}`;
  console.log(`[whatsapp/templates] DELETE ${GRAPH_API}${path}`);
  try {
    const result = await graph<{ success: boolean }>(path, { method: "DELETE" });
    console.log(`[whatsapp/templates] DELETE ${name}: ${JSON.stringify(result)}`);
    return result;
  } catch (error) {
    if (!(error instanceof MetaApiError)) throw error;
    console.error(`[whatsapp/templates] DELETE ${name}: HTTP ${error.httpStatus} ${JSON.stringify(error.details)}`);
    if (error.code === 100 && /need permission/i.test(error.message)) {
      throw new MetaApiError(
        `A Meta recusou a exclusão: o usuário do sistema não tem acesso à conta do WhatsApp ${accountId}. No Meta Business, atribua esta conta a ele com controle total. Se o erro continuar, gere um novo token com os escopos whatsapp_business_management e whatsapp_business_messaging e atualize o .env do servidor.`,
        error.code,
        error.httpStatus,
        error.details,
      );
    }
    throw error;
  }
}

/**
 * Componentes do modelo na Cloud API: cabeçalho de mídia (id da mídia enviada à Meta ou link HTTPS público)
 * ou de texto, corpo com as variáveis e botões de resposta rápida.
 */
export function templateSendComponents(input: {
  params?: string[];
  header?: { kind: "image" | "video" | "document"; id?: string; link?: string; fileName?: string };
  headerParams?: string[];
  quickReplyPayloads?: { index: number; payload: string }[];
}): Record<string, unknown>[] {
  const components: Record<string, unknown>[] = [];
  const { header } = input;
  if (header) {
    if (!header.id && !header.link) throw new Error("Mídia do cabeçalho do modelo sem id nem link.");
    const media: Record<string, string> = header.id ? { id: header.id } : { link: header.link! };
    if (header.kind === "document" && header.fileName) media.filename = header.fileName;
    components.push({ type: "header", parameters: [{ type: header.kind, [header.kind]: media }] });
  } else if (input.headerParams?.length) {
    components.push({ type: "header", parameters: input.headerParams.map((text) => ({ type: "text", text })) });
  }
  if (input.params?.length) {
    components.push({ type: "body", parameters: input.params.map((text) => ({ type: "text", text })) });
  }
  (input.quickReplyPayloads ?? []).forEach(({ index, payload }) => {
    components.push({ type: "button", sub_type: "quick_reply", index: String(index), parameters: [{ type: "payload", payload }] });
  });
  return components;
}

export async function sendTemplate(
  phone: string,
  name: string,
  language: string,
  params: string[] = [],
  headerImage?: { mimetype: string; fileName: string; base64?: string; url?: string; mediaId?: string; kind?: "image" | "video" | "document" },
  headerParams: string[] = [],
  quickReplyPayloads: { index: number; payload: string }[] = [],
) {
  const { phoneNumberId } = getConfig();
  const header = headerImage
    ? { id: headerImage.mediaId ?? await uploadMedia(headerImage), kind: headerImage.kind ?? "image", fileName: headerImage.fileName }
    : undefined;
  const components = templateSendComponents({ params, header, headerParams, quickReplyPayloads });
  if (header) console.log(`[whatsapp/template] ${name} para ${normalizePhone(phone).slice(-4)}: cabeçalho ${header.kind} (mídia ${header.id})`);
  return graph<{ messages: { id: string }[] }>(`/${phoneNumberId}/messages`, {
    method: "POST",
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: normalizePhone(phone),
      type: "template",
      template: {
        name,
        language: { code: language },
        ...(components.length > 0 ? { components } : {}),
      },
    }),
  });
}

export async function getPhoneInfo() {
  const { phoneNumberId } = getConfig();
  const data = await graph<{
    display_phone_number?: string;
    verified_name?: string;
    status?: string;
    quality_rating?: string;
  }>(`/${phoneNumberId}?fields=display_phone_number,verified_name,status,quality_rating`);
  return {
    number: data.display_phone_number ?? null,
    verifiedName: data.verified_name ?? null,
    status: data.status ?? null,
    quality: data.quality_rating ?? null,
  };
}

const BLOCKER_TEXT: Record<number, { description: string; solution: string }> = {
  141006: {
    description: "Há um problema com a forma de pagamento da conta. Isso bloqueia o envio de mensagens iniciadas pela empresa.",
    solution: "Cadastre uma nova forma de pagamento na conta do WhatsApp Business no Meta Business.",
  },
  141010: {
    description: "A conta do WhatsApp Business não tem uma conta de pagamento vinculada.",
    solution: "Vincule uma conta de pagamento no Meta Business.",
  },
  141008: {
    description: "A conta de pagamento da conta do WhatsApp Business está inativa ou com pendências.",
    solution: "Regularize a conta de pagamento no Meta Business.",
  },
};

/**
 * Limite de mensagens (tier) do número e se a conta está apta a enviar.
 * `can_send_message` da WABA reflete problemas como forma de pagamento ausente.
 */
export async function getMessagingInfo() {
  const { phoneNumberId, accountId } = getConfig();
  const phone = await graph<{
    whatsapp_business_manager_messaging_limit?: string;
    throughput?: { level?: string };
  }>(`/${phoneNumberId}?fields=whatsapp_business_manager_messaging_limit,throughput`).catch(() => null);
  const waba = accountId
    ? await graph<{
        health_status?: {
          can_send_message?: string;
          entities?: { entity_type?: string; can_send_message?: string; errors?: { error_code?: number; error_description?: string; possible_solution?: string }[] }[];
        };
      }>(`/${accountId}?fields=health_status`).catch(() => null)
    : null;
  const tier = phone?.whatsapp_business_manager_messaging_limit ?? null;
  const tierMatch = tier ? /^TIER_(\d+)(K)?$/.exec(tier) : null;
  const dailyLimit = tierMatch ? Number(tierMatch[1]) * (tierMatch[2] ? 1000 : 1) : tier === "TIER_UNLIMITED" ? -1 : null;
  const blockers = (waba?.health_status?.entities ?? []).flatMap((entity) =>
    (entity.errors ?? []).map((error) => {
      const known = error.error_code ? BLOCKER_TEXT[error.error_code] : undefined;
      return {
        code: error.error_code ?? null,
        description: known?.description ?? error.error_description ?? "",
        solution: known?.solution ?? error.possible_solution ?? "",
      };
    }),
  );
  return {
    tier,
    dailyLimit,
    throughput: phone?.throughput?.level ?? null,
    canSendMessage: waba?.health_status?.can_send_message ?? null,
    blockers,
  };
}

/**
 * Check the phone number quality and status.
 * Returns connection state compatible with the existing UI.
 */
export async function getConnectionState(): Promise<string> {
  try {
    const { phoneNumberId } = getConfig();
    const data = await graph<{
      id: string;
      verified_name?: string;
      code_verification_status?: string;
      display_phone_number?: string;
      quality_rating?: string;
      platform_type?: string;
      throughput?: { level?: string };
      name_status?: string;
      status?: string;
    }>(`/${phoneNumberId}?fields=verified_name,code_verification_status,display_phone_number,quality_rating,platform_type,name_status,status`);

    // Meta API phone numbers are always "connected" if the API responds successfully
    // The status field indicates registration status
    if (data.status === "BANNED" || data.code_verification_status === "REJECTED") {
      return "close";
    }
    return "open";
  } catch {
    return "close";
  }
}

/**
 * Get the connected phone number from Meta API.
 */
export async function getConnectedNumber(): Promise<string | null> {
  try {
    const { phoneNumberId } = getConfig();
    const data = await graph<{
      id: string;
      display_phone_number?: string;
    }>(`/${phoneNumberId}?fields=display_phone_number`);

    return data.display_phone_number ? `+${data.display_phone_number.replace(/\D/g, "")}` : null;
  } catch {
    return null;
  }
}

/**
 * No-op for Meta API compatibility.
 * Meta Cloud API doesn't need instance creation — the phone number is pre-registered.
 */
export async function ensureInstance() {
  // Nothing to do — Meta Cloud API uses pre-registered phone numbers
}

/**
 * Not applicable for Meta Cloud API.
 * Returns empty object since there's no QR code pairing flow.
 */
export function connectInstance() {
  return Promise.resolve({ base64: null, pairingCode: null });
}

/**
 * Not applicable for Meta Cloud API.
 * Deregistration would require Meta Business Suite, not an API call.
 */
export function logoutInstance() {
  return Promise.resolve({ ok: true });
}