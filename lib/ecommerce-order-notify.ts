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

/* "legacy" é o modelo anterior (já aprovado): usado enquanto o novo texto aguarda aprovação da Meta.
   Os parâmetros do modelo antigo são sempre os primeiros do novo. */
const TEMPLATES: Record<NoticeKind, { name: string; legacy: string; body: string; examples: string[] }> = {
  awaiting_payment: {
    name: "loja_aguardando_pagamento_v2",
    legacy: "loja_aguardando_pagamento",
    body: "Olá, {{1}}! Recebemos seu pedido #{{2}} na loja online da Óticas Brasil. Para garantir sua compra, é só concluir o pagamento via {{3}} no valor de {{4}}. O código para pagar fica em Minhas compras, no site. Qualquer dúvida, responda esta mensagem.",
    examples: ["Maria", "AB12CD34", "Pix", "R$ 489,90"],
  },
  payment_confirmed: {
    name: "loja_pagamento_aprovado_v2",
    legacy: "loja_pagamento_confirmado",
    body: "Oba, {{1}}! O pagamento do seu pedido #{{2}} foi aprovado. Agora é com a gente: já estamos separando tudo com carinho e avisamos por aqui a cada etapa, até chegar em você.",
    examples: ["Maria", "AB12CD34"],
  },
  shipped_delivery: {
    name: "loja_pedido_a_caminho_v2",
    legacy: "loja_pedido_enviado",
    body: "Boa notícia, {{1}}! Seu pedido #{{2}} da Óticas Brasil está a caminho. Código de rastreio: {{3}}. Você também acompanha a entrega em Minhas compras, no site.",
    examples: ["Maria", "AB12CD34", "AA123456789BR"],
  },
  shipped_pickup: {
    name: "loja_pronto_retirada_v2",
    legacy: "loja_pedido_pronto_retirada",
    body: "Boa notícia, {{1}}! Seu pedido #{{2}} já está pronto e esperando por você na {{3}}. É só levar um documento com foto. Até já!",
    examples: ["Maria", "AB12CD34", "Loja 05 - Baixada"],
  },
  completed: {
    name: "loja_pedido_concluido_v2",
    legacy: "loja_pedido_concluido",
    body: "Obrigado pela compra, {{1}}! Seu pedido #{{2}} foi concluído e esperamos que você ame seus óculos. Se puder, avalie o produto em Minhas compras, no site: sua opinião ajuda muito outros clientes.",
    examples: ["Maria", "AB12CD34"],
  },
  canceled: {
    name: "loja_pedido_cancelado_v2",
    legacy: "loja_pedido_cancelado",
    body: "Olá, {{1}}. Confirmamos o cancelamento do seu pedido #{{2}} na loja online da Óticas Brasil. {{3}} Se quiser ajuda para escolher outro modelo ou fazer uma nova compra, é só responder esta mensagem.",
    examples: ["Maria", "AB12CD34", "O estorno já foi solicitado no seu cartão."],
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
  if (kind === "awaiting_payment") {
    const total = Number(order.total || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    return [firstName, shortId, order.paymentMethod === "boleto" ? "boleto" : "Pix", total];
  }
  if (kind === "canceled") {
    const paymentStatus = String(order.paymentStatus || "");
    const refund = paymentStatus === "refunded"
      ? (order.paymentMethod === "pix"
        ? "O valor já foi devolvido para a conta que fez o Pix."
        : "O estorno já foi solicitado no seu cartão e aparece na fatura em até 2 ciclos.")
      : paymentStatus === "refund_pending"
        ? "Nossa equipe vai entrar em contato para devolver o valor do boleto."
        : "Como o pagamento não foi concluído, nenhum valor foi cobrado.";
    return [firstName, shortId, refund];
  }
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
    const list = await ensureOrderTemplates();
    const approved = (name: string) => list.find((item) => item.name === name && item.language === LANGUAGE && item.status === "APPROVED");
    // Texto novo quando aprovado; até lá, o modelo antigo
    const template = approved(spec.name) ?? approved(spec.legacy);
    if (!template) return void await save("sem_modelo", `Modelo ${spec.name} ainda não aprovado na Meta.`);

    const firstName = String(contact.name || "").trim().split(/\s+/)[0] || "cliente";
    const allParams = paramsFor(kind, order, firstName);
    const paramCount = (template.body.match(/\{\{\d+\}\}/g) || []).length;
    const params = allParams.slice(0, paramCount);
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
