import "server-only";
import type { ChatConversation, ChatMessage } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { listTemplates, sendMedia, sendTemplate, sendText } from "@/lib/meta-whatsapp";
import { readFile, uploadFile } from "@/lib/minio";
import type { ChatActor } from "@/lib/chat/access";
import { addAudit, addSystemMessage, firstDispatch, isBlocked, isWindowOpen } from "@/lib/chat/conversation";
import { isInstagramAddress } from "@/lib/chat/phone";
import { convertToM4a, convertToOggOpus } from "@/lib/chat/audio";
import { estimateVoiceSeconds } from "@/lib/chat/presence";
import type { ChatAttachment } from "@/lib/chat/media-rules";
import type { ChatInteractiveList } from "@/lib/chat/types";
import { withoutDashes } from "@/lib/chat/text";
import { sendWithRetry } from "@/lib/chat/meta-failure";
import { AI_AUTHOR_NAME, sanitizeAiResponse } from "@/lib/ai/sanitize";

/** Texto da IA: sem travessão/hífen como pontuação (trava em código, além da regra do prompt). */
const automaticText = (rawText: string, authorName: string) => (authorName === AI_AUTHOR_NAME ? sanitizeAiResponse(rawText) : withoutDashes(rawText));
import { readOperatorSettings } from "@/lib/chat/operator-presence";
import { signWithName } from "@/lib/chat/presence-status";
import { deliverImageOrText, downloadImage } from "@/lib/ai/product-image";

export class ChatRuleError extends Error {
  constructor(message: string, public status: number, public code?: string) {
    super(message);
  }
}

export type OutgoingTemplate = { name: string; language: string; params: string[]; headerParams?: string[]; headerMedia?: ChatAttachment };

export type OutgoingMessage = {
  text: string;
  internal: boolean;
  replyToId?: string;
  attachment?: ChatAttachment;
  template?: OutgoingTemplate;
  /** Conversa encerrada: reabre e devolve a conversa atualizada. Sem ele (ex.: agendadas), o envio é recusado. */
  reopen?: () => Promise<ChatConversation>;
};

const failureText = (error: unknown) => (error instanceof Error ? error.message : "Falha ao enviar.").replace(/^Meta WhatsApp API:\s*/, "").slice(0, 500);

// Importado só quando a conversa é do Instagram: o módulo também grava conversas e puxaria um ciclo.
const instagram = () => import("@/lib/instagram/server");

/** Texto pelo canal da conversa. */
const sendTextTo = async (phone: string, text: string, replyToId?: string) =>
  isInstagramAddress(phone) ? (await instagram()).sendDirectText(phone, text, replyToId) : sendText(phone, text, replyToId);

const windowClosedText = (phone: string) => isInstagramAddress(phone)
  ? "Faz mais de 24h desde a última mensagem do cliente. O Instagram só libera a resposta quando ele escrever de novo."
  : "Faz mais de 24h desde a última mensagem do cliente. Envie um modelo aprovado.";

/** Grava a tentativa e o resultado; a linha nunca é apagada, nem em caso de falha. */
async function deliver(messageId: string, send: () => Promise<{ messages?: { id: string }[] }>) {
  try {
    // Erro passageiro da Meta (131000, 130429, 5xx): mais 2 tentativas, após 2 s e 5 s.
    const result = await sendWithRetry(send);
    return await prisma.chatMessage.update({ where: { id: messageId }, data: { delivery: "sent", failureReason: null, externalId: result.messages?.[0]?.id ?? null } });
  } catch (error) {
    console.error(`[chat] falha no envio da mensagem ${messageId}:`, error);
    return prisma.chatMessage.update({ where: { id: messageId }, data: { delivery: "failed", failureReason: failureText(error) } });
  }
}

/**
 * Mensagem automática com foto (produto achado na web): baixa e confere a imagem, guarda no armazenamento, envia
 * com legenda (até 1024 caracteres, o resto em texto). Qualquer falha invalida a foto e manda a resposta em texto.
 */
export async function sendAutomaticImage(conversation: Pick<ChatConversation, "id" | "phone">, imageUrl: string, rawText: string, authorName: string, invalidate: () => Promise<unknown>, productSku?: string) {
  if (await isBlocked(conversation.phone)) return null;
  const text = automaticText(rawText, authorName);
  await deliverImageOrText({
    sendImage: async (caption) => {
      const file = await downloadImage(imageUrl);
      const sent = await sendMedia(conversation.phone, { mimetype: file.mime, fileName: file.name, base64: file.bytes.toString("base64") }, caption);
      // Só grava depois do aceite da Meta: falha não deixa foto "falhou" no histórico, a resposta segue em texto.
      const stored = await uploadFile(file.bytes, file.name, file.mime, `chat/ai/${conversation.id}`).catch(() => null);
      const attachment: ChatAttachment | null = stored ? { kind: "image", name: file.name, mime: file.mime, size: file.bytes.length, key: stored.key } : null;
      const now = new Date();
      await prisma.chatMessage.create({
        data: {
          conversationId: conversation.id, author: "bot", authorName, text: caption, delivery: "sent", createdAt: now,
          externalId: (sent as { messages?: { id: string }[] })?.messages?.[0]?.id ?? null,
          ...(attachment ? { attachment: attachment as unknown as Prisma.InputJsonValue } : {}),
          // Código do produto da foto: a IA não reenvia a mesma foto na mesma etapa da conversa.
          ...(productSku ? { metaMedia: { productImageSku: productSku } as unknown as Prisma.InputJsonValue } : {}),
        },
      });
      await prisma.chatConversation.update({ where: { id: conversation.id }, data: { lastMessageAt: now } });
    },
    sendText: (value) => sendAutomaticMessage(conversation, value, undefined, undefined, authorName),
    invalidate,
  }, text);
}

/**
 * Nota de voz automática (automações): converte para ogg/opus mono (exigência da Meta para voz), guarda no
 * armazenamento e envia com voice: true, chegando como áudio gravado na hora (player de voz, sem "encaminhada").
 * beforeSend roda depois da conversão, com a duração estimada (ex.: "gravando áudio..." pelo tempo do áudio).
 */
export async function sendAutomaticAudio(conversation: Pick<ChatConversation, "id" | "phone">, input: { bytes: Buffer; name: string }, authorName: string, beforeSend?: (seconds: number) => Promise<unknown>) {
  if (await isBlocked(conversation.phone)) return null;
  const bytes = await convertToOggOpus(input.bytes);
  const name = (input.name.replace(/\.[^.]+$/, "") || "audio") + ".ogg";
  const seconds = estimateVoiceSeconds(bytes.length);
  const stored = await uploadFile(bytes, name, "audio/ogg", `chat/automations/${conversation.id}`);
  const attachment: ChatAttachment = { kind: "audio", name, mime: "audio/ogg", size: bytes.length, key: stored.key };
  if (beforeSend) await beforeSend(seconds);
  const now = new Date();
  const message = await prisma.chatMessage.create({
    data: { conversationId: conversation.id, author: "bot", authorName, text: "", delivery: "sending", createdAt: now, attachment: attachment as unknown as Prisma.InputJsonValue },
  });
  await prisma.chatConversation.update({ where: { id: conversation.id }, data: { lastMessageAt: now } });
  return deliver(message.id, () => sendMedia(conversation.phone, { mimetype: "audio/ogg", fileName: name, base64: bytes.toString("base64") }));
}

/** Nova tentativa de mensagem que falhou; a reserva impede dois relógios de reenviarem a mesma. */
export async function resendAutomatic(messageId: string, send: () => Promise<{ messages?: { id: string }[] }>) {
  const claimed = await prisma.chatMessage.updateMany({ where: { id: messageId, delivery: "failed" }, data: { delivery: "sending" } });
  if (claimed.count === 0) return null;
  return deliver(messageId, send);
}

/**
 * "Tentar novamente" na bolha que falhou: reenvia o mesmo texto ao número atual da conversa (que pode já ter
 * mudado para a variante com/sem o 9). Só texto livre, dentro da janela de 24h; modelo e mídia saem pelo envio normal.
 */
export async function retryFailedMessage(message: ChatMessage, conversation: ChatConversation) {
  if (message.delivery !== "failed" || message.internal || (message.author !== "agent" && message.author !== "bot")) throw new ChatRuleError("Esta mensagem não está com falha de envio.", 409, "not_failed");
  const meta = (message.metaMedia ?? {}) as { template?: unknown };
  if (message.attachment || meta.template || !message.text.trim()) throw new ChatRuleError("Reenvie modelos e arquivos pelo campo de mensagem.", 422, "not_text");
  if (await isBlocked(conversation.phone)) throw new ChatRuleError("Este número está bloqueado e não recebe mensagens.", 422, "blocked");
  if (!isWindowOpen(conversation.lastInboundAt)) throw new ChatRuleError(windowClosedText(conversation.phone), 422, "window_closed");
  const sent = await resendAutomatic(message.id, () => sendTextTo(conversation.phone, message.text));
  if (!sent) throw new ChatRuleError("A mensagem já está sendo reenviada.", 409, "busy");
  return sent;
}

/** Assume para quem responde, só se ninguém assumiu antes. */
export async function assumeFor(actor: ChatActor, conversation: Pick<ChatConversation, "id" | "assigneeId">) {
  if (conversation.assigneeId === actor.id) return;
  const agent = await prisma.chatAgent.findUnique({ where: { userId: actor.id } });
  if (agent && agent.capacity > 0) {
    const open = await prisma.chatConversation.count({ where: { assigneeId: actor.id, closedAt: null } });
    if (open >= agent.capacity) throw new ChatRuleError("Você atingiu seu limite de conversas simultâneas.", 409, "at_capacity");
  }
  const updated = await prisma.chatConversation.updateMany({
    where: { id: conversation.id, assigneeId: null, closedAt: null },
    data: { assigneeId: actor.id, status: "in_progress", waitingSince: null, unreadCount: 0 },
  });
  if (updated.count === 0) {
    const current = await prisma.chatConversation.findUnique({ where: { id: conversation.id }, select: { assignee: { select: { name: true } } } });
    throw new ChatRuleError(`${current?.assignee?.name ?? "Outra pessoa"} já assumiu esta conversa.`, 409, "already_assigned");
  }
  await addSystemMessage(conversation.id, `${actor.name} assumiu a conversa`);
  await addAudit({ userId: actor.id, action: "conversation.assume", targetId: conversation.id, before: { assigneeId: null }, after: { assigneeId: actor.id } });
  // Cancela o Acompanhamento automático pendente desta conversa (a trava fica ocupada: nunca dispara depois).
  await firstDispatch(`budget-recovery:${conversation.id}`).catch(() => undefined);
}

async function templateText(template: OutgoingTemplate) {
  const found = (await listTemplates()).find((item) => item.name === template.name && item.language === template.language);
  const fill = (text: string, values: string[]) => text.replace(/\{\{(\d+)\}\}/g, (_, index: string) => values[Number(index) - 1] ?? "");
  const body = fill(found?.body ?? template.name, template.params);
  const header = found?.headerFormat === "TEXT" ? fill(found.headerText, template.headerParams ?? []) : "";
  return { found, text: header ? `${header}\n\n${body}` : body };
}

const HEADER_KINDS: Record<string, "image" | "video" | "document"> = { IMAGE: "image", VIDEO: "video", DOCUMENT: "document" };

async function templateHeader(found: Awaited<ReturnType<typeof templateText>>["found"], media?: ChatAttachment) {
  const kind = HEADER_KINDS[found?.headerFormat ?? ""];
  if (!found || !kind) return undefined;
  if (media) return { kind, mimetype: media.mime.split(";")[0], fileName: media.name, base64: (await readFile(media.key)).toString("base64") };
  if (kind !== "image") throw new Error("Este modelo exige um arquivo no cabeçalho.");
  if (!found.headerImageUrl) throw new Error("Este modelo exige uma imagem e a Meta não retornou a do modelo.");
  const downloaded = await fetch(found.headerImageUrl);
  if (!downloaded.ok) throw new Error("Não foi possível carregar a imagem do modelo.");
  return {
    mimetype: downloaded.headers.get("content-type")?.split(";")[0] || "image/jpeg",
    fileName: "header",
    base64: Buffer.from(await downloaded.arrayBuffer()).toString("base64"),
  };
}

/** Direct: áudio em m4a e o arquivo vai por link assinado, que a Meta busca na hora. */
async function sendInstagramAttachment(conversation: ChatConversation, messageId: string, attachment: ChatAttachment, replyToId?: string) {
  let file = attachment;
  if (attachment.kind === "audio") {
    const bytes = await convertToM4a(await readFile(attachment.key));
    const name = attachment.name.replace(/\.[^.]+$/, "") + ".m4a";
    const { key } = await uploadFile(bytes, name, "audio/mp4", attachment.key.split("/").slice(0, -2).join("/"));
    file = { ...attachment, key, name, mime: "audio/mp4", size: bytes.length };
    await prisma.chatMessage.update({ where: { id: messageId }, data: { attachment: file as unknown as Prisma.InputJsonValue } });
  }
  return (await instagram()).sendDirectFile(conversation.phone, file, replyToId);
}

async function sendAttachment(conversation: ChatConversation, messageId: string, attachment: ChatAttachment, caption: string, replyToId?: string) {
  if (isInstagramAddress(conversation.phone)) return sendInstagramAttachment(conversation, messageId, attachment, replyToId);
  let bytes = await readFile(attachment.key);
  let file = attachment;

  // Todo áudio passa pela conversão: o ogg do Firefox pode vir em estéreo e a Meta só aceita mono.
  if (attachment.kind === "audio") {
    const received = bytes.length;
    bytes = await convertToOggOpus(bytes);
    console.log(`[chat] áudio convertido: mime=${attachment.mime} entrada=${received} bytes saída=${bytes.length} bytes`);
    const name = attachment.name.replace(/\.[^.]+$/, "") + ".ogg";
    const { key } = await uploadFile(bytes, name, "audio/ogg", attachment.key.split("/").slice(0, -2).join("/"));
    file = { ...attachment, key, name, mime: "audio/ogg", size: bytes.length };
    await prisma.chatMessage.update({ where: { id: messageId }, data: { attachment: file as unknown as Prisma.InputJsonValue } });
  }

  return sendMedia(
    conversation.phone,
    { mimetype: file.mime.split(";")[0], fileName: file.name, base64: bytes.toString("base64") },
    caption || undefined,
    { asDocument: file.kind === "document", replyToId },
  );
}

async function loadQuote(conversationId: string, replyToId?: string) {
  if (!replyToId) return null;
  const original = await prisma.chatMessage.findFirst({
    where: { id: replyToId, conversationId, internal: false },
    select: { id: true, author: true, authorName: true, text: true, externalId: true },
  });
  if (!original) return null;
  return {
    externalId: original.externalId ?? undefined,
    replyTo: { author: original.authorName ?? (original.author === "customer" ? "Cliente" : "Atendimento"), text: original.text.slice(0, 300), messageId: original.id },
  };
}

/** Envio do atendente: valida, grava como "enviando" e só então fala com a Meta. */
export async function sendAgentMessage(actor: ChatActor, conversation: ChatConversation, input: OutgoingMessage): Promise<ChatMessage> {
  if (input.internal) {
    const note = await prisma.chatMessage.create({
      data: { conversationId: conversation.id, author: "agent", authorUserId: actor.id, authorName: actor.name, text: input.text, internal: true },
    });
    await prisma.chatConversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date() } });
    return note;
  }

  if (conversation.closedAt && !input.reopen) throw new ChatRuleError("Conversa encerrada. Reabra para responder.", 409, "closed");
  if (await isBlocked(conversation.phone)) throw new ChatRuleError("Este número está bloqueado e não recebe mensagens.", 422, "blocked");
  if (!input.template && !isWindowOpen(conversation.lastInboundAt)) {
    throw new ChatRuleError(windowClosedText(conversation.phone), 422, "window_closed");
  }

  if (isInstagramAddress(conversation.phone)) {
    if (input.template) throw new ChatRuleError("Modelos são do WhatsApp e não valem no Instagram.", 422, "no_template");
    const problem = (await instagram()).directProblem(input.text, input.attachment);
    if (problem) throw new ChatRuleError(problem, 422, "instagram_rule");
  }

  // Só reabre depois das validações: envio recusado não deixa a conversa aberta à toa.
  if (conversation.closedAt && input.reopen) conversation = await input.reopen();
  await assumeFor(actor, conversation);

  const now = new Date();
  // Assinatura do atendente (/configuracoes): só em texto livre, nunca em nota interna, modelo ou legenda de mídia.
  const plain = withoutDashes(input.text);
  const sign = !input.template && !input.attachment && (await readOperatorSettings()).signMessagesWithName;
  const text = sign ? signWithName(plain, actor.name) : plain;
  const template = input.template ? await templateText(input.template) : null;
  const quote = await loadQuote(conversation.id, input.replyToId);
  // Áudio não leva legenda, e no Instagram nenhum arquivo leva: o texto sai como outra mensagem.
  const splitCaption = input.attachment?.kind === "audio" || (!!input.attachment && isInstagramAddress(conversation.phone));
  const attachment = input.attachment ?? input.template?.headerMedia;

  const message = await prisma.chatMessage.create({
    data: {
      conversationId: conversation.id,
      author: "agent",
      authorUserId: actor.id,
      authorName: actor.name,
      text: template?.text ?? (splitCaption ? "" : text),
      delivery: "sending",
      createdAt: now,
      ...(attachment ? { attachment: attachment as unknown as Prisma.InputJsonValue } : {}),
      ...(quote ? { replyTo: quote.replyTo } : {}),
    },
  });

  await prisma.chatConversation.update({
    where: { id: conversation.id },
    data: { status: "in_progress", waitingSince: null, unreadCount: 0, lastMessageAt: now },
  });

  const sent = await deliver(message.id, async () => {
    if (input.template) {
      return sendTemplate(conversation.phone, input.template.name, input.template.language, input.template.params, await templateHeader(template?.found, input.template.headerMedia), input.template.headerParams);
    }
    if (input.attachment) return sendAttachment(conversation, message.id, input.attachment, splitCaption ? "" : text, quote?.externalId);
    return sendTextTo(conversation.phone, text, quote?.externalId);
  });

  if (splitCaption && text) {
    await sendAgentMessage(actor, { ...conversation, assigneeId: actor.id }, { text, internal: false });
  }
  return sent;
}

/** Mensagem automática: gravada antes de sair, para quem assumir ver o que já foi dito. */
export async function sendAutomaticMessage(conversation: Pick<ChatConversation, "id" | "phone">, rawText: string, send?: () => Promise<{ messages?: { id: string }[] }>, interactive?: ChatInteractiveList, authorName = "Atendimento automático") {
  if (await isBlocked(conversation.phone)) {
    console.log(`[bot] ${conversation.id}: mensagem automática não enviada (número bloqueado)`);
    return null;
  }
  const text = automaticText(rawText, authorName);
  const now = new Date();
  const message = await prisma.chatMessage.create({
    data: {
      conversationId: conversation.id, author: "bot", authorName, text, delivery: "sending", createdAt: now,
      // Lista interativa: a estrutura fica em metaMedia (sem id, não é mídia pendente) para o atendimento mostrar como o cliente vê.
      ...(interactive ? { metaMedia: { interactive } as unknown as Prisma.InputJsonValue } : {}),
    },
  });
  await prisma.chatConversation.update({ where: { id: conversation.id }, data: { lastMessageAt: now } });
  return deliver(message.id, send ?? (() => sendTextTo(conversation.phone, text)));
}
