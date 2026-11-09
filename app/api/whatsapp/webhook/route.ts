import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { runAutomation } from "@/lib/chat/automation";
import { notifyChatChange } from "@/lib/chat/events";
import { recordInbound, type MetaInboundMessage } from "@/lib/chat/inbound";
import { phoneVariants } from "@/lib/chat/phone";
import { setPresence } from "@/lib/chat/presence";
import { rememberInboundMedia } from "@/lib/whatsapp";

/*
 * Webhook da Evolution API. Os eventos chegam no formato do Baileys e são traduzidos para o
 * formato que o restante do CRM já entende (o mesmo da API oficial), para gravar conversa,
 * status de entrega e respostas de campanha sem mudar o fluxo do atendimento.
 */

function validToken(received: string | null) {
  const expected = process.env.WHATSAPP_WEBHOOK_TOKEN;
  if (!expected || !received) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

type StatusEvent = {
  id?: string;
  status?: string;
  timestamp?: string;
  recipient_id?: string;
  errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[];
};

const statusRank = { queued: 0, sent: 1, delivered: 2, read: 3, replied: 4 } as const;

const chatDeliveryBefore = { sent: ["sending"], delivered: ["sending", "sent"], read: ["sending", "sent", "delivered"] } as const;

// Tiques do atendimento: mesma regra de não regredir, por externalId.
async function updateChatDelivery(event: StatusEvent) {
  if (!event.id) return;
  if (event.status === "failed") {
    const error = event.errors?.[0];
    await prisma.chatMessage.updateMany({
      where: { externalId: event.id, delivery: { not: "read" } },
      data: { delivery: "failed", failureReason: (error?.error_data?.details ?? error?.title ?? error?.message ?? "Falha informada pelo WhatsApp").slice(0, 500) },
    });
  } else if (event.status === "sent" || event.status === "delivered" || event.status === "read") {
    await prisma.chatMessage.updateMany({
      where: { externalId: event.id, delivery: { in: [...chatDeliveryBefore[event.status]] } },
      data: { delivery: event.status },
    });
  } else {
    return;
  }
  const message = await prisma.chatMessage.findUnique({ where: { externalId: event.id }, select: { conversationId: true } });
  if (message) await prisma.chatConversation.update({ where: { id: message.conversationId }, data: { updatedAt: new Date() } });
}

// Atualiza o registro da mensagem da campanha; nunca retrocede o status (ex.: read não volta para delivered).
async function updateMessageStatus(event: StatusEvent) {
  await updateChatDelivery(event).catch((failure) => console.error("[whatsapp/webhook] atualizar entrega do chat:", failure));
  if (!event.id || !event.status) return;
  const message = await prisma.campaignMessage.findUnique({ where: { whatsappMsgId: event.id }, select: { id: true, status: true } });
  if (!message) return;
  const at = event.timestamp ? new Date(Number(event.timestamp) * 1000) : new Date();
  if (event.status === "failed") {
    const error = event.errors?.[0];
    await prisma.campaignMessage.update({
      where: { id: message.id },
      data: { status: "failed", failedAt: at, failureReason: (error?.title ?? error?.message ?? "Falha informada pelo WhatsApp").slice(0, 500) },
    });
    return;
  }
  if (event.status !== "sent" && event.status !== "delivered" && event.status !== "read") return;
  if (message.status !== "failed" && statusRank[message.status as keyof typeof statusRank] >= statusRank[event.status]) return;
  await prisma.campaignMessage.update({
    where: { id: message.id },
    data: { status: event.status, ...(event.status === "sent" ? { sentAt: at } : event.status === "delivered" ? { deliveredAt: at } : { readAt: at }) },
  });
}

// Salva a mensagem recebida; a resposta à campanha é registrada em recordInbound.
async function handleInboundMessage(msg: MetaInboundMessage) {
  if (!msg.id || !msg.from) return;
  const receivedAt = msg.timestamp ? new Date(Number(msg.timestamp) * 1000) : new Date();
  const text = msg.text?.body ?? msg.image?.caption ?? msg.video?.caption ?? msg.document?.caption ?? null;
  const mediaType = msg.type === "text" ? null : msg.type ?? null;

  const contact = await prisma.contact.findFirst({
    where: { phone: { in: phoneVariants(msg.from) } },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });

  await prisma.inboundMessage.upsert({
    where: { whatsappMsgId: msg.id },
    create: { whatsappMsgId: msg.id, contactId: contact?.id ?? null, phone: msg.from, text, mediaType, receivedAt },
    update: { text, mediaType, receivedAt },
  });
}

/* ------------------------------------------------------------------------------------------------
 * Tradução Baileys → formato do CRM
 * ----------------------------------------------------------------------------------------------*/

type BaileysMedia = { caption?: string; mimetype?: string; fileName?: string; contextInfo?: { stanzaId?: string } };
type BaileysMessage = {
  conversation?: string;
  extendedTextMessage?: { text?: string; contextInfo?: { stanzaId?: string } };
  imageMessage?: BaileysMedia;
  videoMessage?: BaileysMedia;
  audioMessage?: BaileysMedia;
  documentMessage?: BaileysMedia;
  documentWithCaptionMessage?: { message?: { documentMessage?: BaileysMedia } };
  stickerMessage?: BaileysMedia;
  locationMessage?: { degreesLatitude?: number; degreesLongitude?: number; name?: string; address?: string };
  contactMessage?: { displayName?: string; vcard?: string };
  contactsArrayMessage?: { contacts?: { displayName?: string; vcard?: string }[] };
  listResponseMessage?: { title?: string; singleSelectReply?: { selectedRowId?: string } };
  buttonsResponseMessage?: { selectedDisplayText?: string };
  templateButtonReplyMessage?: { selectedDisplayText?: string };
  reactionMessage?: unknown;
  protocolMessage?: unknown;
  ephemeralMessage?: { message?: BaileysMessage };
  viewOnceMessage?: { message?: BaileysMessage };
  viewOnceMessageV2?: { message?: BaileysMessage };
  base64?: string;
};

type UpsertData = {
  key?: { remoteJid?: string; remoteJidAlt?: string; senderPn?: string; fromMe?: boolean; id?: string };
  pushName?: string;
  senderPn?: string;
  message?: BaileysMessage;
  messageTimestamp?: number | string;
};

function unwrap(message: BaileysMessage | undefined): BaileysMessage | undefined {
  let current = message;
  for (let i = 0; i < 3 && current; i++) {
    const inner = current.ephemeralMessage?.message ?? current.viewOnceMessage?.message ?? current.viewOnceMessageV2?.message;
    if (!inner) break;
    current = { ...inner, base64: current.base64 ?? inner.base64 };
  }
  return current;
}

/** Número do cliente: em contas com LID o JID não é telefone, e o número real vem em campo à parte. */
function customerPhone(data: UpsertData) {
  const jid = data.key?.remoteJid ?? "";
  if (/@(g\.us|broadcast|newsletter)$/.test(jid)) return null;
  const candidates = jid.endsWith("@lid") ? [data.key?.remoteJidAlt, data.key?.senderPn, data.senderPn] : [jid];
  const found = candidates.find((value) => value && /@s\.whatsapp\.net$/.test(value)) ?? candidates.find(Boolean);
  const digits = found?.split("@")[0]?.split(":")[0]?.replace(/\D/g, "");
  return digits && digits.length >= 10 ? digits : null;
}

const vcardPhone = (vcard?: string) => /waid=(\d+)/.exec(vcard ?? "")?.[1] ?? /TEL[^:]*:([+\d\s-]+)/.exec(vcard ?? "")?.[1]?.trim();

function toInbound(data: UpsertData): MetaInboundMessage | null {
  const id = data.key?.id;
  const from = customerPhone(data);
  const message = unwrap(data.message);
  if (!id || !from || !message || data.key?.fromMe) return null;
  const base = { id, from, timestamp: data.messageTimestamp ? String(data.messageTimestamp) : undefined };

  const media = (kind: "image" | "video" | "audio" | "document" | "sticker", item: BaileysMedia): MetaInboundMessage => {
    if (message.base64) rememberInboundMedia(id, message.base64, item.mimetype ?? "application/octet-stream");
    return {
      ...base,
      type: kind,
      context: item.contextInfo?.stanzaId ? { id: item.contextInfo.stanzaId } : undefined,
      [kind]: { id, mime_type: item.mimetype?.split(";")[0], caption: item.caption, filename: item.fileName },
    };
  };

  if (message.reactionMessage || message.protocolMessage) return { ...base, type: "reaction" };
  if (message.conversation !== undefined) return { ...base, type: "text", text: { body: message.conversation } };
  if (message.extendedTextMessage) {
    const stanza = message.extendedTextMessage.contextInfo?.stanzaId;
    return { ...base, type: "text", text: { body: message.extendedTextMessage.text ?? "" }, context: stanza ? { id: stanza } : undefined };
  }
  if (message.imageMessage) return media("image", message.imageMessage);
  if (message.videoMessage) return media("video", message.videoMessage);
  if (message.audioMessage) return media("audio", message.audioMessage);
  if (message.documentMessage) return media("document", message.documentMessage);
  if (message.documentWithCaptionMessage?.message?.documentMessage) return media("document", message.documentWithCaptionMessage.message.documentMessage);
  if (message.stickerMessage) return media("sticker", message.stickerMessage);
  if (message.locationMessage) {
    const location = message.locationMessage;
    return { ...base, type: "location", location: { latitude: location.degreesLatitude, longitude: location.degreesLongitude, name: location.name, address: location.address } };
  }
  if (message.contactMessage || message.contactsArrayMessage) {
    const list = message.contactsArrayMessage?.contacts ?? [message.contactMessage!];
    return { ...base, type: "contacts", contacts: list.map((item) => ({ name: { formatted_name: item.displayName }, phones: [{ phone: vcardPhone(item.vcard) }] })) };
  }
  if (message.listResponseMessage) return { ...base, type: "interactive", interactive: { list_reply: { title: message.listResponseMessage.title } } };
  const buttonText = message.buttonsResponseMessage?.selectedDisplayText ?? message.templateButtonReplyMessage?.selectedDisplayText;
  if (buttonText) return { ...base, type: "button", button: { text: buttonText } };
  return { ...base, type: "unknown" };
}

const STATUS_MAP: Record<string, StatusEvent["status"]> = {
  SERVER_ACK: "sent",
  DELIVERY_ACK: "delivered",
  READ: "read",
  PLAYED: "read",
  ERROR: "failed",
};

type UpdateData = { keyId?: string; messageId?: string; key?: { id?: string }; status?: string | number; remoteJid?: string };

const NUMERIC_STATUS: Record<number, string> = { 0: "ERROR", 2: "SERVER_ACK", 3: "DELIVERY_ACK", 4: "READ", 5: "PLAYED" };

function toStatus(data: UpdateData): StatusEvent | null {
  const id = data.keyId ?? data.key?.id;
  const raw = typeof data.status === "number" ? NUMERIC_STATUS[data.status] : data.status;
  const status = raw ? STATUS_MAP[raw] : undefined;
  if (!id || !status) return null;
  return { id, status, timestamp: String(Math.floor(Date.now() / 1000)), recipient_id: data.remoteJid?.split("@")[0], ...(status === "failed" ? { errors: [{ title: "O WhatsApp não entregou a mensagem." }] } : {}) };
}

const eventName = (value: unknown) => String(value ?? "").toUpperCase().replace(/\./g, "_");

export async function POST(request: Request) {
  if (!validToken(new URL(request.url).searchParams.get("token"))) {
    console.error("[whatsapp/webhook] token inválido ou WHATSAPP_WEBHOOK_TOKEN ausente.");
    return new Response("Unauthorized", { status: 401 });
  }

  let payload: { event?: string; data?: unknown };
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ ok: true });
  }

  const event = eventName(payload.event);
  const items = (Array.isArray(payload.data) ? payload.data : [payload.data]).filter(Boolean);

  if (event === "MESSAGES_UPDATE") {
    for (const item of items as UpdateData[]) {
      const status = toStatus(item);
      if (!status) continue;
      await updateMessageStatus(status).catch((failure) => console.error("[whatsapp/webhook] atualizar status:", failure));
    }
    notifyChatChange();
    return NextResponse.json({ ok: true });
  }

  if (event === "PRESENCE_UPDATE") {
    // { id: jid, presences: { [jid]: { lastKnownPresence: "composing" | "recording" | "paused" | ... } } }
    for (const item of items as { id?: string; presences?: Record<string, { lastKnownPresence?: string }> }[]) {
      for (const [jid, presence] of Object.entries(item.presences ?? {})) {
        if (!/@s\.whatsapp\.net$/.test(jid) && !(item.id ?? "").endsWith("@s.whatsapp.net")) continue;
        const source = /@s\.whatsapp\.net$/.test(jid) ? jid : item.id!;
        setPresence(source.split("@")[0].split(":")[0], presence.lastKnownPresence ?? "");
      }
    }
    return NextResponse.json({ ok: true });
  }

  if (event === "CONNECTION_UPDATE") {
    console.log(`[whatsapp/webhook] conexão: ${(payload.data as { state?: string } | undefined)?.state ?? "?"}`);
    return NextResponse.json({ ok: true });
  }

  if (event !== "MESSAGES_UPSERT") return NextResponse.json({ ok: true });

  for (const item of items as UpsertData[]) {
    const msg = toInbound(item);
    if (!msg) continue;
    if (msg.type !== "reaction") {
      await handleInboundMessage(msg).catch((failure) => console.error("[whatsapp/webhook] processar inbound:", failure));
    }
    let recorded;
    try {
      recorded = await recordInbound(msg, item.pushName);
    } catch (failure) {
      // Sem a conversa gravada, a mensagem se perderia: 500 faz a Evolution tentar de novo.
      console.error("[whatsapp/webhook] gravar conversa:", failure);
      return new Response("Falha ao gravar", { status: 500 });
    }
    if (recorded) {
      notifyChatChange();
      await runAutomation(recorded).catch((failure) => console.error("[whatsapp/webhook] fluxo automático:", failure));
      notifyChatChange();
    }
  }
  return NextResponse.json({ ok: true });
}
