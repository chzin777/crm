/**
 * Canal de WhatsApp do CRM da Avodah: Evolution API (Baileys) que já roda no servidor.
 *
 * Expõe a mesma interface que o CRM usava com a Meta Cloud API, para que atendimento,
 * campanhas e NPS continuem iguais. Diferenças importantes em relação à Meta:
 *  - não existe janela de 24h nem aprovação de modelos: os modelos ficam no banco
 *    (MessageTemplate) e são enviados como texto/imagem comuns;
 *  - lista interativa vira texto numerado (o cliente responde com o número);
 *  - a mídia recebida chega em base64 no próprio webhook.
 *
 * Variáveis: EVOLUTION_API_URL, EVOLUTION_API_KEY, EVOLUTION_INSTANCE.
 */
import "server-only";
import { prisma } from "@/lib/prisma";
import { ensureBucket, keyFromFileUrl, readFile, uploadFile } from "@/lib/minio";

const INSTANCE = () => process.env.EVOLUTION_INSTANCE || "avodah-crm";

function getConfig() {
  const baseUrl = process.env.EVOLUTION_API_URL?.replace(/\/+$/, "");
  const apiKey = process.env.EVOLUTION_API_KEY;
  if (!baseUrl || !apiKey) {
    throw new Error("Evolution API não configurada. Defina EVOLUTION_API_URL e EVOLUTION_API_KEY no .env.");
  }
  return { baseUrl, apiKey };
}

/** Erro devolvido pela Evolution. O nome antigo continua exportado para o disparo de campanhas. */
export class WhatsAppApiError extends Error {
  constructor(message: string, public code?: number, public httpStatus?: number, public details?: unknown) {
    super(message);
    this.name = "WhatsAppApiError";
  }
}
export { WhatsAppApiError as MetaApiError };

async function evolution<T>(path: string, init?: RequestInit): Promise<T> {
  const { baseUrl, apiKey } = getConfig();
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...init,
      cache: "no-store",
      headers: { "Content-Type": "application/json", apikey: apiKey, ...init?.headers },
      signal: init?.signal ?? AbortSignal.timeout(60_000),
    });
  } catch {
    throw new Error(`Não foi possível conectar à Evolution API em ${baseUrl}. Verifique se ela está rodando.`);
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = body?.response?.message ?? body?.message ?? body?.error ?? response.statusText;
    const text = Array.isArray(detail) ? detail.map((item) => (typeof item === "string" ? item : JSON.stringify(item))).join(", ") : typeof detail === "string" ? detail : JSON.stringify(detail);
    // Sem "code" numérico: o disparo de campanhas trata como falha do destinatário, não como bloqueio da conta.
    throw new WhatsAppApiError(`WhatsApp: ${text}`, undefined, response.status, body);
  }
  return body as T;
}

type SendResult = { messages: { id: string }[] };
type EvolutionMessage = { key?: { id?: string } };

const toResult = (data: EvolutionMessage): SendResult => ({ messages: data?.key?.id ? [{ id: data.key.id }] : [] });

/** Formato E.164 sem "+", como a Evolution espera: 5562999999999. */
export function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) throw new Error("Telefone inválido.");
  return digits.startsWith("55") && digits.length >= 12 ? digits : `55${digits}`;
}

const jidFor = (phone: string) => `${normalizePhone(phone)}@s.whatsapp.net`;

/** Citação: a Evolution procura a mensagem original pelo id; se não achar, envia sem citar. */
async function withQuote(replyToId: string | undefined, send: (quoted?: Record<string, unknown>) => Promise<EvolutionMessage>) {
  if (!replyToId) return send();
  try {
    return await send({ key: { id: replyToId }, message: { conversation: "" } });
  } catch (error) {
    console.warn("[whatsapp] citação recusada, reenviando sem citar:", error instanceof Error ? error.message : error);
    return send();
  }
}

export async function sendText(phone: string, text: string, replyToId?: string): Promise<SendResult> {
  const number = normalizePhone(phone);
  const data = await withQuote(replyToId, (quoted) =>
    evolution<EvolutionMessage>(`/message/sendText/${INSTANCE()}`, {
      method: "POST",
      body: JSON.stringify({ number, text, ...(quoted ? { quoted } : {}) }),
    }),
  );
  return toResult(data);
}

/** Lista interativa não é confiável fora da API oficial: vira texto numerado e o cliente responde com o número. */
export async function sendList(phone: string, list: { body: string; button: string; rows: { id: string; title: string }[] }) {
  const lines = list.rows.map((row) => row.title);
  return sendText(phone, [list.body, "", ...lines, "", "_Responda com o número da opção._"].join("\n"));
}

/* ------------------------------------------------------------------------------------------------
 * Mídia
 * ----------------------------------------------------------------------------------------------*/

type MediaFile = { mimetype: string; fileName: string; base64?: string; url?: string };

/** Mídia recebida pelo webhook (base64) fica aqui alguns minutos, até a gravação da mensagem buscá-la. */
const globalMedia = globalThis as unknown as { __waInboundMedia?: Map<string, { base64: string; mime: string; at: number }> };
const inboundMedia = (globalMedia.__waInboundMedia ??= new Map());
const INBOUND_MEDIA_TTL_MS = 10 * 60_000;

export function rememberInboundMedia(messageId: string, base64: string, mime: string) {
  const now = Date.now();
  for (const [key, value] of inboundMedia) if (now - value.at > INBOUND_MEDIA_TTL_MS) inboundMedia.delete(key);
  inboundMedia.set(messageId, { base64, mime, at: now });
}

/** Baixa a mídia recebida: primeiro o base64 que veio no webhook; senão pede à Evolution. */
export async function downloadMedia(mediaId: string, maxBytes: number) {
  const cached = inboundMedia.get(mediaId);
  let base64 = cached?.base64;
  let mime = cached?.mime;
  if (!base64) {
    const data = await evolution<{ base64?: string; mimetype?: string }>(`/chat/getBase64FromMediaMessage/${INSTANCE()}`, {
      method: "POST",
      body: JSON.stringify({ message: { key: { id: mediaId } }, convertToMp4: false }),
    });
    base64 = data.base64;
    mime = data.mimetype;
  }
  if (!base64) throw new Error("A Evolution não devolveu o arquivo da mensagem.");
  inboundMedia.delete(mediaId);
  const buffer = Buffer.from(base64.replace(/^data:[^,]*,/, ""), "base64");
  if (buffer.length > maxBytes) throw new Error("Mídia acima do limite.");
  return { buffer, mime: mime?.split(";")[0] || "application/octet-stream" };
}

/** Arquivos preparados uma vez e reusados em vários envios (ex.: cabeçalho de campanha). */
const globalUploads = globalThis as unknown as { __waUploads?: Map<string, MediaFile> };
const preparedUploads = (globalUploads.__waUploads ??= new Map());

async function toBase64(file: MediaFile) {
  if (file.base64) return file.base64;
  if (!file.url) throw new Error("Arquivo sem base64 ou URL.");
  // Arquivo guardado pelo próprio CRM: lê direto do disco, sem passar pela rota com sessão.
  const ownKey = keyFromFileUrl(file.url);
  if (ownKey) return (await readFile(ownKey)).toString("base64");
  const response = await fetch(file.url, { cache: "no-store" });
  if (!response.ok) throw new Error(`Falha ao baixar mídia de ${file.url}`);
  return Buffer.from(await response.arrayBuffer()).toString("base64");
}

export async function uploadMedia(file: MediaFile): Promise<string> {
  const id = `local-${crypto.randomUUID()}`;
  if (preparedUploads.size > 50) preparedUploads.delete(preparedUploads.keys().next().value as string);
  preparedUploads.set(id, { mimetype: file.mimetype, fileName: file.fileName, base64: await toBase64(file) });
  return id;
}

export async function sendMedia(
  phone: string,
  file: MediaFile,
  caption?: string,
  options: { asDocument?: boolean; replyToId?: string } = {},
): Promise<SendResult> {
  const number = normalizePhone(phone);
  const media = await toBase64(file);

  if (!options.asDocument && file.mimetype.startsWith("audio/")) {
    // Áudio vai como mensagem de voz (PTT), com a barra de reprodução nativa.
    const data = await evolution<EvolutionMessage>(`/message/sendWhatsAppAudio/${INSTANCE()}`, {
      method: "POST",
      body: JSON.stringify({ number, audio: media }),
    });
    return toResult(data);
  }

  const mediatype = options.asDocument ? "document" : file.mimetype.startsWith("image/") ? "image" : file.mimetype.startsWith("video/") ? "video" : "document";
  const data = await withQuote(options.replyToId, (quoted) =>
    evolution<EvolutionMessage>(`/message/sendMedia/${INSTANCE()}`, {
      method: "POST",
      body: JSON.stringify({
        number,
        mediatype,
        mimetype: file.mimetype,
        fileName: file.fileName,
        media,
        ...(caption ? { caption } : {}),
        ...(quoted ? { quoted } : {}),
      }),
    }),
  );
  return toResult(data);
}

/** Confirma a leitura no celular do cliente (tiques azuis). */
export async function markMessageRead(messageId: string, phone?: string) {
  if (!phone) return { success: false };
  await evolution(`/chat/markMessageAsRead/${INSTANCE()}`, {
    method: "POST",
    body: JSON.stringify({ readMessages: [{ remoteJid: jidFor(phone), fromMe: false, id: messageId }] }),
  });
  return { success: true };
}

/* ------------------------------------------------------------------------------------------------
 * Modelos (guardados no banco)
 * ----------------------------------------------------------------------------------------------*/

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
};

export type TemplateHeaderImage = { mimetype: string; fileName: string; buffer: Buffer };

export type TemplateContent = {
  body: string;
  examples: string[];
  footer?: string;
  buttons?: TemplateButton[];
  headerImage?: TemplateHeaderImage;
  headerText?: string;
};

/** Rota pública que serve a imagem do cabeçalho (é a mesma imagem enviada aos clientes). */
export const templateImagePath = (id: string) => `/api/whatsapp/templates/image/${id}`;

type TemplateRow = Awaited<ReturnType<typeof prisma.messageTemplate.findMany>>[number];

function toTemplate(row: TemplateRow): WhatsAppTemplate {
  return {
    id: row.id,
    name: row.name,
    status: "APPROVED",
    category: row.category,
    language: row.language,
    body: row.body,
    footer: row.footer,
    headerFormat: row.headerImageKey ? "IMAGE" : row.headerText ? "TEXT" : null,
    headerText: row.headerText,
    headerImageUrl: row.headerImageKey ? templateImagePath(row.id) : null,
    buttons: (row.buttons as TemplateButton[] | null) ?? [],
    examples: (row.examples as string[] | null) ?? [],
  };
}

export async function listTemplates(): Promise<WhatsAppTemplate[]> {
  const rows = await prisma.messageTemplate.findMany({ orderBy: { createdAt: "desc" } });
  return rows.map(toTemplate);
}

export async function readTemplateImage(id: string): Promise<TemplateHeaderImage | null> {
  const row = await prisma.messageTemplate.findUnique({ where: { id }, select: { headerImageKey: true, headerImageMime: true } });
  if (!row?.headerImageKey) return null;
  const mimetype = row.headerImageMime ?? "image/jpeg";
  return { mimetype, fileName: mimetype === "image/png" ? "modelo.png" : "modelo.jpg", buffer: await readFile(row.headerImageKey) };
}

/** Aceita a URL do próprio CRM (cabeçalho guardado no banco) ou uma URL externa. */
export async function downloadTemplateImage(url: string): Promise<TemplateHeaderImage> {
  const own = /\/api\/whatsapp\/templates\/image\/([^/?#]+)/.exec(url);
  if (own) {
    const image = await readTemplateImage(own[1]);
    if (!image) throw new Error("Não foi possível recuperar a imagem atual do modelo. Selecione a imagem novamente.");
    return image;
  }
  const response = await fetch(url, { cache: "no-store" }).catch(() => null);
  if (!response?.ok) throw new Error("Não foi possível recuperar a imagem atual do modelo. Selecione a imagem novamente.");
  const type = response.headers.get("content-type")?.split(";")[0] ?? "";
  const mimetype = type === "image/png" ? "image/png" : "image/jpeg";
  return { mimetype, fileName: mimetype === "image/png" ? "modelo.png" : "modelo.jpg", buffer: Buffer.from(await response.arrayBuffer()) };
}

async function storeHeaderImage(image: TemplateHeaderImage | undefined) {
  if (!image) return null;
  await ensureBucket();
  const { key } = await uploadFile(image.buffer, image.fileName, image.mimetype, "templates");
  return { headerImageKey: key, headerImageMime: image.mimetype };
}

export async function createTemplate(input: TemplateContent & { name: string; language: string; category: "UTILITY" | "MARKETING" }) {
  const existing = await prisma.messageTemplate.findUnique({ where: { name_language: { name: input.name, language: input.language } }, select: { id: true } });
  if (existing) throw new Error("Já existe um modelo com este nome e idioma.");
  const image = await storeHeaderImage(input.headerImage);
  const row = await prisma.messageTemplate.create({
    data: {
      name: input.name,
      language: input.language,
      category: input.category,
      body: input.body,
      footer: input.footer ?? "",
      headerText: input.headerText ?? "",
      buttons: (input.buttons ?? []) as object[],
      examples: input.examples,
      ...(image ?? {}),
    },
  });
  return { id: row.id, status: "APPROVED", category: row.category };
}

export async function editTemplate(id: string, input: TemplateContent) {
  const image = await storeHeaderImage(input.headerImage);
  await prisma.messageTemplate.update({
    where: { id },
    data: {
      body: input.body,
      footer: input.footer ?? "",
      headerText: input.headerText ?? "",
      buttons: (input.buttons ?? []) as object[],
      examples: input.examples,
      ...(image ?? { headerImageKey: null, headerImageMime: null }),
    },
  });
  return { success: true };
}

export async function findTemplate(id: string, name: string) {
  const row = await prisma.messageTemplate.findFirst({ where: { id, name }, select: { id: true } });
  return row ? { id: row.id, status: "APPROVED" } : null;
}

export async function deleteTemplate(id: string, name: string) {
  await prisma.messageTemplate.deleteMany({ where: { id, name } });
  return { success: true };
}

const fill = (text: string, values: string[]) => text.replace(/\{\{(\d+)\}\}/g, (match, index: string) => values[Number(index) - 1] ?? match);

/** Monta o texto final do modelo: cabeçalho, corpo, rodapé e botões como links/opções. */
export function renderTemplate(template: Pick<WhatsAppTemplate, "body" | "footer" | "headerText" | "buttons">, params: string[] = [], headerParams: string[] = []) {
  const parts: string[] = [];
  const header = template.headerText ? fill(template.headerText, headerParams) : "";
  if (header) parts.push(`*${header}*`);
  parts.push(fill(template.body, params));
  if (template.footer) parts.push(`_${template.footer}_`);
  const buttons = template.buttons.map((button) => {
    if (button.type === "URL") return `🔗 ${button.text}: ${button.url}`;
    if (button.type === "PHONE_NUMBER") return `📞 ${button.text}: ${button.phone_number}`;
    return `▸ ${button.text}`;
  });
  if (buttons.length > 0) parts.push(buttons.join("\n"));
  return parts.join("\n\n");
}

export async function sendTemplate(
  phone: string,
  name: string,
  language: string,
  params: string[] = [],
  headerImage?: { mimetype: string; fileName: string; base64?: string; url?: string; mediaId?: string; kind?: "image" | "video" | "document" },
  headerParams: string[] = [],
): Promise<SendResult> {
  const row = await prisma.messageTemplate.findUnique({ where: { name_language: { name, language } } });
  if (!row) throw new WhatsAppApiError(`Modelo "${name}" não encontrado.`, undefined, 404);
  const template = toTemplate(row);
  const text = renderTemplate(template, params, headerParams);

  let media: MediaFile | null = null;
  if (headerImage?.mediaId) media = preparedUploads.get(headerImage.mediaId) ?? null;
  if (!media && headerImage && (headerImage.base64 || headerImage.url)) media = headerImage;
  if (!media && row.headerImageKey) {
    const image = await readTemplateImage(row.id);
    if (image) media = { mimetype: image.mimetype, fileName: image.fileName, base64: image.buffer.toString("base64") };
  }

  if (media) {
    const asDocument = headerImage?.kind === "document";
    return sendMedia(phone, media, text, { asDocument });
  }
  return sendText(phone, text);
}

/* ------------------------------------------------------------------------------------------------
 * Conexão (QR Code)
 * ----------------------------------------------------------------------------------------------*/

type InstanceInfo = {
  instanceName?: string;
  name?: string;
  number?: string | null;
  ownerJid?: string | null;
  profileName?: string | null;
  connectionStatus?: string;
};

async function fetchInstance(): Promise<InstanceInfo | null> {
  type InstanceResponse = InstanceInfo & { instance?: InstanceInfo };
  const data = await evolution<InstanceResponse | InstanceResponse[]>(`/instance/fetchInstances?instanceName=${encodeURIComponent(INSTANCE())}`);
  const instances = (Array.isArray(data) ? data : [data]).map((item) => item.instance ?? item);
  return instances.find((item) => item.instanceName === INSTANCE() || item.name === INSTANCE()) ?? instances[0] ?? null;
}

export async function getPhoneInfo() {
  const instance = await fetchInstance();
  const phone = instance?.ownerJid?.split("@")[0]?.split(":")[0] ?? instance?.number ?? null;
  return {
    number: phone ? `+${phone.replace(/\D/g, "")}` : null,
    verifiedName: instance?.profileName ?? null,
    status: instance?.connectionStatus ?? null,
    quality: null,
  };
}

/** Sem limites de tier: a Evolution usa um número comum de WhatsApp. */
export async function getMessagingInfo() {
  return {
    tier: null as string | null,
    dailyLimit: null as number | null,
    throughput: null as string | null,
    canSendMessage: "AVAILABLE" as string | null,
    blockers: [] as { code: number | null; description: string; solution: string }[],
  };
}

export async function getConnectionState(): Promise<string> {
  try {
    const data = await evolution<{ instance?: { state?: string } }>(`/instance/connectionState/${INSTANCE()}`);
    return data.instance?.state ?? "unknown";
  } catch {
    return "close";
  }
}

export async function getConnectedNumber(): Promise<string | null> {
  try {
    return (await getPhoneInfo()).number;
  } catch {
    return null;
  }
}

const WEBHOOK_EVENTS = ["MESSAGES_UPSERT", "MESSAGES_UPDATE", "CONNECTION_UPDATE", "PRESENCE_UPDATE"];

const presenceSubscribed = new Map<string, number>();
const PRESENCE_RESUBSCRIBE_MS = 5 * 60_000;

/**
 * O WhatsApp só avisa "digitando" de quem a conta assinou a presença.
 * A Evolution assina ao enviar uma presença; "paused" é o estado normal, então nada muda para o cliente.
 */
export async function watchPresence(phone: string) {
  const number = normalizePhone(phone);
  const last = presenceSubscribed.get(number) ?? 0;
  if (Date.now() - last < PRESENCE_RESUBSCRIBE_MS) return;
  presenceSubscribed.set(number, Date.now());
  await evolution(`/chat/sendPresence/${INSTANCE()}`, {
    method: "POST",
    body: JSON.stringify({ number, presence: "paused", delay: 0 }),
  }).catch(() => presenceSubscribed.delete(number));
}

function webhookUrl() {
  const base = (process.env.WHATSAPP_WEBHOOK_BASE_URL || "").replace(/\/+$/, "");
  const token = process.env.WHATSAPP_WEBHOOK_TOKEN;
  if (!base || !token) return null;
  return `${base}/api/whatsapp/webhook?token=${encodeURIComponent(token)}`;
}

/** Cria a instância se ainda não existir e mantém o webhook apontando para o CRM. */
export async function ensureInstance() {
  const url = webhookUrl();
  try {
    await evolution(`/instance/create`, {
      method: "POST",
      body: JSON.stringify({
        instanceName: INSTANCE(),
        integration: "WHATSAPP-BAILEYS",
        qrcode: true,
        ...(url ? { webhook: { url, byEvents: false, base64: true, events: WEBHOOK_EVENTS } } : {}),
      }),
    });
  } catch {
    // instância já existe
  }
  if (url) {
    await evolution(`/webhook/set/${INSTANCE()}`, {
      method: "POST",
      body: JSON.stringify({ webhook: { enabled: true, url, webhookByEvents: false, webhookBase64: true, events: WEBHOOK_EVENTS } }),
    }).catch((error) => console.error("[whatsapp] configurar webhook:", error instanceof Error ? error.message : error));
  }
}

export function connectInstance() {
  return evolution<{ base64?: string; code?: string; pairingCode?: string }>(`/instance/connect/${INSTANCE()}`);
}

export function logoutInstance() {
  return evolution(`/instance/logout/${INSTANCE()}`, { method: "DELETE" });
}
