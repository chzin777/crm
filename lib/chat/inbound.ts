import "server-only";
import { Prisma, type ChatMessage } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { downloadMedia } from "@/lib/meta-whatsapp";
import { ensureBucket, uploadFile } from "@/lib/minio";
import { attributeCampaignReply } from "@/lib/chat/campaign-origin";
import { AUTO_REPLY_AUTHOR, detectAutoReply, type AutoReplyVerdict } from "@/lib/chat/auto-reply";
import { openConversationFor } from "@/lib/chat/conversation";
import { awaitsSurveyVoice, recordSurveyReply } from "@/lib/chat/nps";
import { absorbPostCloseCourtesy } from "@/lib/chat/post-close";
import { extensionFor, MAX_MEDIA_BYTES, safeFileName, type AttachmentKind, type ChatAttachment } from "@/lib/chat/media-rules";
import { formatPhone, phoneVariants } from "@/lib/chat/phone";
import { transcribeMessageAudio, transcribeStoredAudio } from "@/lib/chat/transcription";
import { classifyNoise } from "@/lib/chat/noise";
import { absorbNoise, campaignReplyContext, classifyCampaignReply, openEngagement, triageImage } from "@/lib/chat/noise-db";

import { isCustomerMessage, MEDIA_LABELS, mediaFailureReason, reactionText, readContent, type MetaInboundMessage, type MetaMedia } from "@/lib/chat/inbound-content";
import { notifyChatChange } from "@/lib/chat/events";
import { applyRegionTriage, ensureRegionalFlow } from "@/lib/chat/regional-routing-db";

export { isCustomerMessage, type MetaInboundMessage };

async function findOrCreateContact(waId: string, profileName: string | undefined) {
  // O cadastro tem telefones repetidos: a conversa aberta diz com qual contato o cliente já fala.
  const variants = phoneVariants(waId);
  const open = await prisma.chatConversation.findFirst({
    where: { phone: { in: variants }, closedAt: null },
    orderBy: { updatedAt: "desc" },
    select: { contactId: true },
  });
  if (open) return { id: open.contactId };

  const contact = await prisma.contact.findFirst({
    where: { phone: { in: variants } },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (contact) return contact;
  const sourceKey = `whatsapp:${waId}`;
  try {
    return await prisma.contact.upsert({
      where: { sourceKey },
      create: { sourceKey, name: profileName?.trim() || formatPhone(waId), phone: waId },
      update: {},
      select: { id: true },
    });
  } catch (error) {
    // Duas mensagens do mesmo número novo ao mesmo tempo: quem perdeu a corrida usa o contato criado.
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
    const existing = await prisma.contact.findUnique({ where: { sourceKey }, select: { id: true } });
    if (!existing) throw error;
    return existing;
  }
}

let bucketReady = false;

/** O arquivo nunca derruba a mensagem: se o download falhar, ela entra com o rótulo do tipo. */
async function storeMedia(media: MetaMedia & { kind: AttachmentKind }, onError?: (reason: string) => void, onBuffer?: (buffer: Buffer) => void): Promise<ChatAttachment | null> {
  try {
    if (!bucketReady) {
      await ensureBucket();
      bucketReady = true;
    }
    const { buffer, mime } = await downloadMedia(media.id!, MAX_MEDIA_BYTES);
    const type = media.mime_type ?? mime;
    const name = safeFileName(media.filename ?? `${media.kind}.${extensionFor(type)}`);
    const { key } = await uploadFile(buffer, name, type, "chat");
    onBuffer?.(buffer);
    return { kind: media.kind, name, mime: type, size: buffer.length, key };
  } catch (error) {
    // Log detalhado (status HTTP da Meta, token expirado, limite) e motivo curto para a IA avisar o cliente.
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`[chat] falha ao guardar mídia recebida (${media.kind}, id ${media.id}, ${media.mime_type ?? "sem mime"}): ${detail}`, error);
    onError?.(mediaFailureReason(detail));
    return null;
  }
}

type SavedMetaMedia = Pick<MetaMedia, "id" | "mime_type" | "filename"> & { kind: AttachmentKind; error?: string };

/** Nova tentativa de download: a Meta mantém o arquivo por tempo limitado. */
export async function retryInboundMedia(message: Pick<ChatMessage, "id" | "text" | "metaMedia">) {
  const media = message.metaMedia as SavedMetaMedia | null;
  if (!media?.id) return null;
  const attachment = await storeMedia(media);
  if (!attachment) return null;
  const updated = await prisma.chatMessage.update({
    where: { id: message.id },
    data: {
      attachment: attachment as unknown as Prisma.InputJsonValue,
      text: message.text === MEDIA_LABELS[media.kind] ? "" : message.text,
    },
  });
  if (attachment.kind === "audio") void transcribeMessageAudio(updated.id);
  return updated;
}

async function findQuoted(externalId: string | undefined) {
  if (!externalId) return null;
  const original = await prisma.chatMessage.findUnique({ where: { externalId }, select: { id: true, author: true, text: true, authorName: true } });
  if (!original) return null;
  return { author: original.authorName ?? (original.author === "customer" ? "Cliente" : "Atendimento"), text: original.text.slice(0, 300), messageId: original.id };
}

/** Payload bruto só dos tipos fora do comum (texto e mídia comuns não precisam), limitado a 8 KB. */
// Mensagem vinda de anúncio guarda o payload (referral: id, título e link do anúncio) para auditoria do roteamento.
const keepRaw = (message: MetaInboundMessage) => Boolean(message.referral) || !["text", "image", "video", "audio", "document"].includes(message.type ?? "");
function rawOf(message: MetaInboundMessage): Prisma.InputJsonValue {
  const json = JSON.stringify(message);
  return json.length <= 8192 ? JSON.parse(json) as Prisma.InputJsonValue : { truncated: true, type: message.type ?? null, id: message.id ?? null, errors: JSON.parse(JSON.stringify(message.errors ?? null)) };
}

/**
 * Reação do cliente (❤️ numa mensagem): entra na conversa da mensagem reagida como linha leve do cliente, citando a
 * original. Não abre atendimento, não aciona IA/menu/timer. Idempotente pelo wamid (externalId único).
 */
export async function recordReaction(message: MetaInboundMessage) {
  if (message.type !== "reaction" || !message.id || !message.from) return null;
  if (await prisma.chatMessage.findUnique({ where: { externalId: message.id }, select: { id: true } })) return null;
  const target = message.reaction?.message_id
    ? await prisma.chatMessage.findUnique({ where: { externalId: message.reaction.message_id }, select: { conversationId: true } })
    : null;
  const conversationId = target?.conversationId
    ?? (await prisma.chatConversation.findFirst({ where: { phone: { in: phoneVariants(message.from) } }, orderBy: { createdAt: "desc" }, select: { id: true } }))?.id;
  if (!conversationId) return null;
  const quoted = await findQuoted(message.reaction?.message_id);
  try {
    const created = await prisma.chatMessage.create({
      data: {
        conversationId,
        author: "customer",
        text: reactionText(message.reaction?.emoji, quoted?.text ?? null),
        externalId: message.id,
        createdAt: message.timestamp ? new Date(Number(message.timestamp) * 1000) : new Date(),
        ...(quoted ? { replyTo: quoted as Prisma.InputJsonValue } : {}),
        metaRaw: rawOf(message),
      },
      select: { id: true },
    });
    notifyChatChange();
    return { conversationId, messageId: created.id };
  } catch (error) {
    // Mesmo wamid reenviado pela Meta em paralelo: já gravado.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null;
    throw error;
  }
}

export type RecordedInbound = {
  conversationId: string;
  messageId: string;
  text: string;
  /** Id da linha tocada numa lista ou botão; o texto mostra só o título. */
  choiceId: string | null;
  created: boolean;
  /** Preenchido quando a mensagem foi reconhecida como resposta automática do contato (não aciona o menu). */
  autoReply: NonNullable<AutoReplyVerdict>["kind"] | null;
};

/**
 * Grava a mensagem no atendimento. Qualquer erro aqui sobe para o webhook responder 500
 * e a Meta reenviar; a idempotência fica no externalId.
 */
export async function recordInbound(message: MetaInboundMessage, profileName: string | undefined, channelId: string | null = null): Promise<RecordedInbound | null> {
  if (!message.id || !message.from || !isCustomerMessage(message.type)) return null;
  const repeated = await prisma.chatMessage.findUnique({ where: { externalId: message.id }, select: { id: true } });
  if (repeated) return null;

  const receivedAt = message.timestamp ? new Date(Number(message.timestamp) * 1000) : new Date();
  const content = readContent(message);
  // "valeu"/"👍" logo depois do encerramento: fica na conversa encerrada, sem abrir outro atendimento.
  if (await absorbPostCloseCourtesy({ externalId: message.id, phone: message.from, text: content.media ? "" : content.text, isText: message.type === "text", receivedAt })) return null;
  let mediaError: string | undefined;
  let mediaBuffer: Buffer | null = null;
  const store = (media: MetaMedia & { kind: AttachmentKind }) => storeMedia(media, (reason) => { mediaError = reason; }, (buffer) => { mediaBuffer = buffer; });

  // Nota da NPS em áudio: só com pesquisa aguardando resposta, guarda e transcreve antes de decidir se abre atendimento.
  const voiceMedia = content.media?.kind === "audio" && (await awaitsSurveyVoice(message.from, receivedAt)) ? content.media : null;
  const voiceFile = voiceMedia ? await store(voiceMedia) : null;
  const spoken = voiceFile && mediaBuffer ? await transcribeStoredAudio(voiceFile, mediaBuffer) : null;
  const voice = voiceMedia && voiceFile && spoken
    ? { attachment: voiceFile as unknown as Prisma.InputJsonValue, metaMedia: { id: voiceMedia.id, mime_type: voiceMedia.mime_type, filename: voiceMedia.filename, kind: voiceMedia.kind } as Prisma.InputJsonValue }
    : undefined;

  const answeredSurvey = await recordSurveyReply({
    externalId: message.id,
    phone: message.from,
    text: voice && spoken ? spoken : content.media ? "" : content.text,
    voice,
    choiceId: message.interactive?.list_reply?.id ?? message.interactive?.button_reply?.id ?? null,
    isText: message.type === "text" || !!voice,
    receivedAt,
  });
  if (answeredSurvey) {
    if (voice) notifyChatChange();
    return null;
  }

  const attachment = voiceFile ?? (content.media ? await store(content.media) : null);

  // Triagem de ruído (antes de abrir atendimento, fila, IA e timer): figurinha solta, só pontuação/emoji,
  // risada, link aleatório e imagem sem legenda que não é receita/óculos/comprovante. Em atendimento engajado segue normal.
  const noiseKind = classifyNoise({ type: message.type, text: content.text, hasMedia: !!content.media });
  const imageTriage = message.type === "image" && !content.text.trim() && !!attachment && !!mediaBuffer;
  if (noiseKind || imageTriage) {
    const { open, engaged } = await openEngagement(message.from);
    const kind = engaged ? null : noiseKind ?? (attachment && mediaBuffer && (await triageImage({ buffer: mediaBuffer, mime: attachment.mime, name: attachment.name })) === "aleatorio" ? "imagem_aleatoria" as const : null);
    if (kind) {
      const campaign = await campaignReplyContext(message.from, receivedAt);
      await absorbNoise({ kind, phone: message.from, openConversationId: open?.id ?? null, externalId: message.id, text: content.text, receivedAt, attachment, ...(campaign ? { campaignReason: `ruído (${kind})` } : {}) });
      return null;
    }
  }

  const text = content.text || (content.media && !attachment ? MEDIA_LABELS[content.media.kind] : "");
  const choiceId = message.interactive?.list_reply?.id ?? message.interactive?.button_reply?.id ?? null;
  // Ausência/saudação/menu automático do WhatsApp Business de outra empresa (ex.: logo após a campanha).
  const autoReply = await detectAutoReply({
    phone: message.from,
    text,
    receivedAt,
    explicitInteraction: message.type === "button" || message.type === "interactive" || Boolean(choiceId),
  }).catch((error) => {
    console.error("[chat] falha ao avaliar resposta automática:", error);
    return null;
  });
  // Fora de atendimento engajado: ignorada 100% em silêncio (sem abrir atendimento, sem fila, IA
  // ou timer). Fica só no histórico do contato, marcada como resposta automática.
  if (autoReply) {
    const { open, engaged } = await openEngagement(message.from);
    if (!engaged) {
      console.log(`[chat] resposta automática de ${message.from} ignorada (${autoReply.kind}: ${autoReply.detail})`);
      const campaign = await campaignReplyContext(message.from, receivedAt);
      await absorbNoise({ kind: "auto_resposta", phone: message.from, openConversationId: open?.id ?? null, externalId: message.id, text, receivedAt, attachment, authorName: AUTO_REPLY_AUTHOR, ...(campaign ? { campaignReason: autoReply.detail } : {}) });
      return null;
    }
  }

  // Classificador rápido pós-campanha (IA, Structured Output): a última mensagem enviada ao contato foi um disparo e
  // não há atendimento engajado. Robô/ausência/ruído não conta na campanha, não vai para IA de vendas nem fila e a
  // conversa é excluída com o motivo "Não é resposta da campanha". Botão/lista e mídia são sempre interação real.
  if (message.type === "text" && text.trim()) {
    const campaign = await campaignReplyContext(message.from, receivedAt);
    const { open, engaged } = campaign ? await openEngagement(message.from) : { open: null, engaged: true };
    const verdict = campaign && !engaged ? await classifyCampaignReply(text) : null;
    if (verdict?.isAutoReplyOrNoise) {
      console.log(`[chat] mensagem de ${message.from} não é resposta da campanha (IA: ${verdict.reason})`);
      await absorbNoise({ kind: "auto_resposta", phone: message.from, openConversationId: open?.id ?? null, externalId: message.id, text, receivedAt, attachment, authorName: AUTO_REPLY_AUTHOR, campaignReason: verdict.reason });
      return null;
    }
  }

  const contact = await findOrCreateContact(message.from, profileName);
  const { conversation, created } = await openConversationFor(contact.id, message.from);
  const replyTo = await findQuoted(message.context?.id);
  // error: motivo da falha no download (a IA avisa o cliente em vez de ignorar o arquivo).
  // selectedProductRef: modelo escolhido na lista interativa da vitrine (a IA abre a ficha + foto desse item).
  const metaMedia: SavedMetaMedia | { selectedProductRef: string } | null = content.media
    ? { id: content.media.id, mime_type: content.media.mime_type, filename: content.media.filename, kind: content.media.kind, ...(mediaError ? { error: mediaError } : {}) }
    : content.selectedProductRef ? { selectedProductRef: content.selectedProductRef } : null;

  let saved;
  try {
    saved = await prisma.chatMessage.create({
      data: {
        conversationId: conversation.id,
        author: "customer",
        ...(autoReply ? { authorName: AUTO_REPLY_AUTHOR } : {}),
        text,
        externalId: message.id,
        createdAt: receivedAt,
        ...(attachment ? { attachment: attachment as unknown as Prisma.InputJsonValue } : {}),
        ...(spoken ? { transcription: spoken, transcriptionStatus: "done" } : {}),
        ...(metaMedia ? { metaMedia: metaMedia as Prisma.InputJsonValue } : {}),
        ...(replyTo ? { replyTo: replyTo as Prisma.InputJsonValue } : {}),
        ...(keepRaw(message) ? { metaRaw: rawOf(message) } : {}),
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null;
    throw error;
  }

  // Áudio do cliente: transcreve em segundo plano (o chat mostra o texto e a IA usa o mesmo resultado).
  if (attachment?.kind === "audio") void transcribeMessageAudio(saved.id);

  // Conversa nova → gatilho "Nova conversa no WhatsApp" (roteamento por região e outros fluxos), aguardado para a fila
  // já estar certa antes do menu, da IA e do rodízio. Depois, a resposta à triagem de região da IA (quando ligada).
  // Falha aqui nunca perde a mensagem, já gravada.
  if (created) {
    const ad = message.referral;
    const vars: Record<string, string> = {
      ...(ad ? { "anuncio.id": ad.source_id ?? "", "anuncio.titulo": ad.headline ?? "", "anuncio.texto": ad.body ?? "", "anuncio.link": ad.source_url ?? "" } : {}),
      ...(channelId ? { "canal.id": channelId } : {}),
    };
    await ensureRegionalFlow()
      .then(async () => (await import("@/lib/automations/engine-db")).triggerAutomations({ type: "trigger_conversation_opened", text, fromAd: Boolean(ad) }, { contactId: conversation.contactId, conversationId: conversation.id, vars }))
      .catch((error) => console.error("[chat] gatilho de nova conversa:", error));
  } else {
    await applyRegionTriage(conversation, text).catch((error) => console.error("[chat] triagem de região:", error));
  }

  await prisma.chatConversation.update({
    where: { id: conversation.id },
    data: { unreadCount: { increment: 1 } },
  });
  // A Meta pode reenviar mensagem antiga depois de uma nova: as datas da conversa nunca voltam no tempo.
  await prisma.chatConversation.updateMany({
    where: { id: conversation.id, OR: [{ lastInboundAt: null }, { lastInboundAt: { lt: receivedAt } }] },
    // A janela de 24h é por número da empresa: a resposta sai pelo mesmo número que o cliente escreveu.
    data: { lastInboundAt: receivedAt, ...(channelId ? { channelId } : {}) },
  });
  await prisma.chatConversation.updateMany({
    where: { id: conversation.id, OR: [{ lastMessageAt: null }, { lastMessageAt: { lt: receivedAt } }] },
    data: { lastMessageAt: receivedAt },
  });
  await prisma.chatConversation.updateMany({
    where: { id: conversation.id, waitingSince: null, status: { not: "bot" } },
    data: { waitingSince: receivedAt },
  });
  // A mensagem já está gravada: falha aqui não pode fazer a Meta reenviar o evento.
  if (autoReply) {
    console.log(`[chat] mensagem ${message.id} de ${message.from} parece automática (${autoReply.kind}: ${autoReply.detail})`);
  }
  // Só resposta de pessoa chega aqui: robô/ausência/ruído pós-campanha já saiu antes como "Não é resposta da campanha".
  await attributeCampaignReply({ conversation, contactId: contact.id, phone: message.from, receivedAt, quotedId: message.context?.id })
    .catch((error) => console.error("[chat] falha ao identificar campanha da resposta:", error));

  return { conversationId: conversation.id, messageId: saved.id, text, choiceId, created, autoReply: autoReply?.kind ?? null };
}

/**
 * Eco do que a equipe enviou pelo app WhatsApp Business no mesmo número (coexistência).
 * Entra como mensagem da empresa, nunca dispara menu nem reabre conversa encerrada.
 */
export async function recordEcho(message: MetaInboundMessage & { to?: string }): Promise<string | null> {
  if (!message.id || !message.to || !isCustomerMessage(message.type)) return null;
  const repeated = await prisma.chatMessage.findUnique({ where: { externalId: message.id }, select: { id: true } });
  if (repeated) return null;

  const sentAt = message.timestamp ? new Date(Number(message.timestamp) * 1000) : new Date();
  const contact = await findOrCreateContact(message.to, undefined);
  const latest = await prisma.chatConversation.findFirst({
    where: { contactId: contact.id },
    orderBy: [{ closedAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }],
  });
  const conversation = latest ?? (await openConversationFor(contact.id, message.to)).conversation;

  const content = readContent(message);
  const attachment = content.media ? await storeMedia(content.media) : null;
  const text = content.text || (content.media && !attachment ? MEDIA_LABELS[content.media.kind] : "");
  const replyTo = await findQuoted(message.context?.id);
  const metaMedia: SavedMetaMedia | null = content.media
    ? { id: content.media.id, mime_type: content.media.mime_type, filename: content.media.filename, kind: content.media.kind }
    : null;

  try {
    await prisma.chatMessage.create({
      data: {
        conversationId: conversation.id,
        author: "agent",
        authorName: "WhatsApp do aparelho",
        text,
        externalId: message.id,
        delivery: "sent",
        createdAt: sentAt,
        ...(attachment ? { attachment: attachment as unknown as Prisma.InputJsonValue } : {}),
        ...(metaMedia ? { metaMedia: metaMedia as Prisma.InputJsonValue } : {}),
        ...(replyTo ? { replyTo: replyTo as Prisma.InputJsonValue } : {}),
        ...(keepRaw(message) ? { metaRaw: rawOf(message) } : {}),
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null;
    throw error;
  }

  // Quem respondeu pelo aparelho já leu a conversa.
  await prisma.chatConversation.update({ where: { id: conversation.id }, data: { unreadCount: 0 } });
  await prisma.chatConversation.updateMany({
    where: { id: conversation.id, OR: [{ lastMessageAt: null }, { lastMessageAt: { lt: sentAt } }] },
    data: { lastMessageAt: sentAt },
  });
  return conversation.id;
}
