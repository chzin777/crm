import { prisma } from "@/lib/prisma";
import { createTemplate, listTemplates, sendTemplate, type WhatsAppTemplate } from "@/lib/meta-whatsapp";
import { recordDispatchInChat } from "@/lib/chat/dispatch-history";

/**
 * Avisos de pedido da loja online pelo WhatsApp (modelos de Utilidade aprovados pela Meta).
 * O e-commerce manda cada mudança de pedido como order.upsert; aqui cada situação gera no máximo um aviso por pedido.
 * O e-mail do mesmo aviso é enviado pelo próprio e-commerce.
 */

const LANGUAGE = "pt_BR";

type NoticeKind = "awaiting_payment" | "payment_confirmed" | "shipped_delivery" | "shipped_pickup" | "completed" | "canceled";

const TEMPLATES: Record<NoticeKind, { name: string; body: string; examples: string[] }> = {
  awaiting_payment: {
    name: "loja_aguardando_pagamento",
    body: "Olá, {{1}}! Recebemos seu pedido #{{2}} na loja online da Óticas Brasil. Para confirmar, conclua o pagamento via {{3}} em Minha conta > Pedidos, na loja online.",
    examples: ["Maria", "AB12CD34", "Pix"],
  },
  payment_confirmed: {
    name: "loja_pagamento_confirmado",
    body: "Olá, {{1}}! O pagamento do seu pedido #{{2}} na loja online da Óticas Brasil foi confirmado. Já estamos preparando tudo para você.",
    examples: ["Maria", "AB12CD34"],
  },
  shipped_delivery: {
    name: "loja_pedido_enviado",
    body: "Olá, {{1}}! Seu pedido #{{2}} da Óticas Brasil foi enviado. Código de rastreio: {{3}}. Acompanhe também em Minha conta, na loja online.",
    examples: ["Maria", "AB12CD34", "AA123456789BR"],
  },
  shipped_pickup: {
    name: "loja_pedido_pronto_retirada",
    body: "Olá, {{1}}! Seu pedido #{{2}} da Óticas Brasil já está pronto para retirada na {{3}}. Leve um documento com foto.",
    examples: ["Maria", "AB12CD34", "Loja 05 - Baixada"],
  },
  completed: {
    name: "loja_pedido_concluido",
    body: "Olá, {{1}}! Seu pedido #{{2}} da Óticas Brasil foi concluído. Obrigado pela compra! Sua avaliação em Minha conta ajuda outros clientes.",
    examples: ["Maria", "AB12CD34"],
  },
  canceled: {
    name: "loja_pedido_cancelado",
    body: "Olá, {{1}}! Seu pedido #{{2}} da Óticas Brasil foi cancelado. Se tiver alguma dúvida, é só responder esta mensagem.",
    examples: ["Maria", "AB12CD34"],
  },
};

let templatesCache: { at: number; list: WhatsAppTemplate[] } | null = null;

/** Lista os modelos (cache de 10 min) e cria na Meta os que ainda não existem. */
export async function ensureOrderTemplates(force = false): Promise<WhatsAppTemplate[]> {
  if (!force && templatesCache && Date.now() - templatesCache.at < 10 * 60 * 1000) return templatesCache.list;
  const list = await listTemplates();
  let created = false;
  for (const template of Object.values(TEMPLATES)) {
    if (list.some((item) => item.name === template.name && item.language === LANGUAGE)) continue;
    try {
      await createTemplate({ name: template.name, language: LANGUAGE, category: "UTILITY", body: template.body, examples: template.examples });
      created = true;
      console.info(`[loja:avisos] modelo ${template.name} enviado para aprovação da Meta`);
    } catch (error) {
      console.error(`[loja:avisos] falha ao criar o modelo ${template.name}:`, error instanceof Error ? error.message : error);
    }
  }
  templatesCache = { at: Date.now(), list: created ? await listTemplates() : list };
  return templatesCache.list;
}

const kindFor = (order: Record<string, unknown>): NoticeKind | null => {
  const status = String(order.status || "");
  // Pix e boleto esperando pagamento (cartão já sai aprovado ou recusado na hora)
  if (status === "awaiting_payment") {
    return order.paymentStatus === "pending" && (order.paymentMethod === "pix" || order.paymentMethod === "boleto") ? "awaiting_payment" : null;
  }
  if (status === "payment_confirmed") return "payment_confirmed";
  if (status === "shipped") return order.deliveryMethod === "boutique" ? "shipped_pickup" : "shipped_delivery";
  if (status === "completed") return "completed";
  if (status === "canceled") return "canceled";
  return null;
};

const paramsFor = (kind: NoticeKind, order: Record<string, unknown>, firstName: string) => {
  const shortId = String(order.id || "").slice(0, 8).toUpperCase();
  const address = (order.address && typeof order.address === "object" ? order.address : {}) as Record<string, unknown>;
  const pickup = (address.pickupStore && typeof address.pickupStore === "object" ? address.pickupStore : {}) as Record<string, unknown>;
  if (kind === "shipped_delivery") return [firstName, shortId, String(order.trackingCode || "").trim() || "informado em breve em Minha conta"];
  if (kind === "shipped_pickup") return [firstName, shortId, String(pickup.label || "").trim() || "loja escolhida"];
  if (kind === "awaiting_payment") return [firstName, shortId, order.paymentMethod === "boleto" ? "boleto" : "Pix"];
  return [firstName, shortId];
};

/** Envia o aviso da situação atual do pedido, uma vez por pedido e situação. Nunca lança erro. */
export async function notifyEcommerceOrder(contactId: string, order: Record<string, unknown>) {
  const orderId = String(order.id || "");
  const kind = kindFor(order);
  if (!kind || !orderId) return;
  const sourceId = `${orderId}:${kind}`;
  try {
    // Reserva o aviso antes de enviar: dois eventos iguais não mandam a mensagem duas vezes
    const claim = await prisma.commerceSyncRecord.createMany({
      data: { recordType: "order-notify", sourceId, payload: { status: "enviando" } },
      skipDuplicates: true,
    });
    if (!claim.count) return;
    const save = (status: string, error?: string) => prisma.commerceSyncRecord.update({
      where: { recordType_sourceId: { recordType: "order-notify", sourceId } },
      data: { payload: { status, ...(error ? { error: error.slice(0, 500) } : {}), at: new Date().toISOString() } },
    });

    const contact = await prisma.contact.findUnique({ where: { id: contactId }, select: { id: true, name: true, phone: true, invalidWhatsApp: true } });
    if (!contact?.phone) return void await save("sem_telefone");
    if (contact.invalidWhatsApp) return void await save("numero_invalido");

    const spec = TEMPLATES[kind];
    const template = (await ensureOrderTemplates()).find((item) => item.name === spec.name && item.language === LANGUAGE);
    if (!template || template.status !== "APPROVED") return void await save("sem_modelo", `Modelo ${spec.name} ${template ? `com status ${template.status}` : "inexistente"} na Meta.`);

    const firstName = String(contact.name || "").trim().split(/\s+/)[0] || "cliente";
    const params = paramsFor(kind, order, firstName);
    const result = await sendTemplate(contact.phone, template.name, template.language, params);
    const text = params.reduce((body, value, index) => body.replaceAll(`{{${index + 1}}}`, value), template.body);
    await recordDispatchInChat({
      contactId: contact.id,
      phone: contact.phone,
      text,
      externalId: result.messages?.[0]?.id ?? null,
      authorName: "Loja online",
      template: { name: template.name, language: template.language },
    });
    await save("enviado");
  } catch (error) {
    console.error(`[loja:avisos] pedido ${orderId} (${kind}):`, error instanceof Error ? error.message : error);
    await prisma.commerceSyncRecord.update({
      where: { recordType_sourceId: { recordType: "order-notify", sourceId } },
      data: { payload: { status: "falhou", error: (error instanceof Error ? error.message : String(error)).slice(0, 500), at: new Date().toISOString() } },
    }).catch(() => undefined);
  }
}
