import type { AttachmentKind } from "@/lib/chat/media-rules";
import { productSelectRef, selectionText } from "@/lib/ai/interactive-showcase";

/** Leitura pura do payload da Meta (sem banco), separada de inbound.ts para poder ser testada. */
export type MetaMedia = { id?: string; mime_type?: string; caption?: string; filename?: string };

export type MetaInboundMessage = {
  id?: string;
  from?: string;
  timestamp?: string;
  type?: string;
  context?: { id?: string };
  text?: { body?: string };
  image?: MetaMedia;
  video?: MetaMedia;
  audio?: MetaMedia;
  document?: MetaMedia;
  sticker?: MetaMedia;
  location?: { latitude?: number; longitude?: number; name?: string; address?: string };
  contacts?: { name?: { formatted_name?: string }; phones?: { phone?: string }[] }[];
  button?: { text?: string; payload?: string };
  interactive?: {
    type?: string;
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string; description?: string };
    /** Resposta de WhatsApp Flow (formulário). */
    nfm_reply?: { name?: string; body?: string; response_json?: string };
  };
  /** Reação do cliente a uma mensagem (emoji vazio = removeu a reação). */
  reaction?: { message_id?: string; emoji?: string };
  /** "unsupported": a Meta explica o motivo aqui (ex.: 131051 tipo desconhecido). */
  errors?: MetaMessageError[];
};

export type MetaMessageError = { code?: number; title?: string; message?: string; error_data?: { details?: string } };

/** Texto gravado por versões antigas para mensagens "unsupported" (sem o motivo). */
export const LEGACY_UNSUPPORTED_TEXT = "[Mensagem do tipo unsupported]";
const UNSUPPORTED_HINT = "Cliente enviou algo que o WhatsApp Business API não entrega (enquete, visualização única, chamada, evento, figurinha animada/avatar ou mídia não suportada). Peça para enviar de outra forma.";

/**
 * "unsupported" real da Meta: descrição útil para a atendente, com o código/motivo da Meta quando vier.
 * Ex.: "Mensagem não suportada pelo WhatsApp: ... (Meta 131051: Message type unknown)".
 */
export function describeUnsupported(errors: MetaMessageError[] | undefined) {
  const error = errors?.[0];
  const reason = [error?.title ?? error?.message, error?.error_data?.details].filter((item, index, list) => item && list.indexOf(item) === index).join(" · ");
  const code = error?.code ? `Meta ${error.code}${reason ? `: ${reason}` : ""}` : reason;
  return `Mensagem não suportada pelo WhatsApp: ${UNSUPPORTED_HINT}${code ? ` (${code})` : ""}`;
}

/** Texto antigo/técnico gravado no banco → o que a atendente lê (registros anteriores não têm o payload). */
export function displayInboundText(text: string) {
  if (text === LEGACY_UNSUPPORTED_TEXT) return describeUnsupported(undefined);
  const other = /^\[Mensagem do tipo ([\w-]+)\]$/.exec(text);
  return other ? `Mensagem do tipo "${other[1]}" não exibida pelo CRM. Peça ao cliente para enviar de outra forma.` : text;
}

/** Reação: "Reagiu com ❤️" (ou "Removeu a reação" quando o emoji vem vazio), com o trecho da mensagem quando achada. */
export function reactionText(emoji: string | undefined, quoted?: string | null) {
  const head = emoji ? `Reagiu com ${emoji}` : "Removeu a reação";
  const excerpt = quoted?.trim() ? ` à mensagem: "${quoted.trim().replace(/\s+/g, " ").slice(0, 80)}${quoted.trim().length > 80 ? "…" : ""}"` : "";
  return `${head}${excerpt}`;
}

export const MEDIA_LABELS: Record<AttachmentKind, string> = {
  image: "[Imagem]",
  video: "[Vídeo]",
  audio: "[Áudio]",
  document: "[Documento]",
  sticker: "[Figurinha]",
};

function describeLocation(location: NonNullable<MetaInboundMessage["location"]>) {
  const place = [location.name, location.address].filter(Boolean).join(" - ");
  const coordinates = location.latitude !== undefined && location.longitude !== undefined ? `https://maps.google.com/?q=${location.latitude},${location.longitude}` : "";
  return ["📍 Localização", place, coordinates].filter(Boolean).join("\n");
}

function describeContacts(contacts: NonNullable<MetaInboundMessage["contacts"]>) {
  return contacts.map((item) => `👤 ${item.name?.formatted_name ?? "Contato"} ${item.phones?.[0]?.phone ?? ""}`.trim()).join("\n");
}

/**
 * Só o que o cliente realmente enviou. "system" (troca de número, chave de segurança),
 * "reaction", "ephemeral" e "request_welcome" são avisos de protocolo da Meta.
 * "unsupported" fica: é mensagem do cliente que a API não sabe ler (ex.: visualização única).
 */
const CUSTOMER_TYPES = new Set(["text", "image", "video", "audio", "document", "sticker", "location", "contacts", "button", "interactive", "order", "unsupported"]);
export const isCustomerMessage = (type: string | undefined) => CUSTOMER_TYPES.has(type ?? "");

/** Motivo curto e sem dado sensível da falha no download da mídia (o detalhe fica só no log do servidor). */
export function mediaFailureReason(detail: string) {
  if (/limite|too large|maxBytes/i.test(detail)) return "arquivo acima de 16 MB";
  if (/\b(401|403)\b|token|OAuth|expired|expirad/i.test(detail)) return "falha de autorização ao baixar do WhatsApp";
  if (/\b404\b|not found/i.test(detail)) return "arquivo não está mais disponível no WhatsApp";
  return "falha ao baixar o arquivo do WhatsApp";
}

export function readContent(message: MetaInboundMessage): { text: string; media: (MetaMedia & { kind: AttachmentKind }) | null; /** Referência escolhida na lista interativa da vitrine. */ selectedProductRef?: string } {
  switch (message.type) {
    case "text":
      return { text: message.text?.body ?? "", media: null };
    case "image":
    case "video":
    case "audio":
    case "document":
    case "sticker": {
      const media = message[message.type];
      return { text: media?.caption ?? "", media: media?.id ? { ...media, kind: message.type } : null };
    }
    case "location":
      return { text: message.location ? describeLocation(message.location) : "📍 Localização", media: null };
    case "contacts":
      return { text: message.contacts ? describeContacts(message.contacts) : "👤 Contato", media: null };
    case "button":
      return { text: message.button?.text || message.button?.payload || "[Botão]", media: null };
    case "interactive": {
      // Modelo escolhido na vitrine interativa: texto legível no histórico ("Quero ver o modelo: ...").
      const reply = message.interactive?.list_reply;
      const ref = productSelectRef(reply?.id);
      if (ref) return { text: selectionText(ref, reply?.title, reply?.description), media: null, selectedProductRef: ref };
      const flow = message.interactive?.nfm_reply;
      if (flow) return { text: flow.body?.trim() || `Formulário enviado${flow.name ? ` (${flow.name})` : ""}`, media: null };
      return { text: message.interactive?.button_reply?.title ?? reply?.title ?? "[Resposta interativa]", media: null };
    }
    case "unsupported":
      return { text: describeUnsupported(message.errors), media: null };
    default:
      return { text: displayInboundText(`[Mensagem do tipo ${message.type ?? "desconhecido"}]`), media: null };
  }
}
