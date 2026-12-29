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

const PIX_REMINDER_TEMPLATES = {
  before: "pix_aguardando_antes_vencimento",
  after: "pix_aguardando_expirado",
} as const;

let templatesCache: { at: number; list: WhatsAppTemplate[] } | null = null;

/** Lista os modelos (cache de 10 min) e cria na Meta os que ainda não existem. */
export async function ensureOrderTemplates(force = false): Promise<WhatsAppTemplate[]> {
  if (!force && templatesCache && Date.now() - templatesCache.at < 10 * 60 * 1000) return templatesCache.list;
  const list = await listTemplates();
  let created = false;
  for (const template of [...Object.values(TEMPLATES), SALE_ALERT_TEMPLATE]) {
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
        // Devolução manual: boleto sempre; Pix e cartão quando o estorno automático não foi feito.
        ? (order.paymentMethod === "pix"
          ? "Nossa equipe vai entrar em contato por aqui para devolver o valor que você pagou no Pix."
          : order.paymentMethod === "boleto"
            ? "Nossa equipe vai entrar em contato para devolver o valor do boleto."
            : "Nossa equipe vai entrar em contato por aqui para devolver o valor que você pagou.")
        : "Como o pagamento não foi concluído, nenhum valor foi cobrado.";
    return [firstName, shortId, refund];
  }
  return [firstName, shortId];
};

/* ---------- Aviso de nova venda para a equipe (quem direciona os pedidos para as lojas) ---------- */

/** Números que recebem o aviso de nova venda; ECOMMERCE_SALE_ALERT_PHONES (separados por vírgula) substitui a lista. */
const SALE_ALERT_PHONES = (process.env.ECOMMERCE_SALE_ALERT_PHONES || "556292735700")
  .split(",")
  .map((phone) => phone.replace(/\D/g, ""))
  .filter((phone) => phone.length >= 12);

const SALE_ALERT_TEMPLATE = {
  name: "loja_nova_venda_equipe",
  body: [
    "🛍️ *Nova venda na loja online!*",
    "",
    "🧾 Pedido: #{{1}}",
    "👤 Cliente: {{2}}",
    "📱 Telefone: {{3}}",
    "💰 Total: {{4}} no {{5}}",
    "🕶️ Itens: {{6}}",
    "🚚 Entrega: {{7}}",
    "🔗 Painel: {{8}}",
    "",
    "👉 Direcione o pedido para a loja que vai atender. Bora! 🚀",
  ].join("\n"),
  examples: [
    "AB12CD34",
    "Maria Silva",
    "(62) 99999-9999",
    "R$ 489,90",
    "Pix",
    "1x Óculos de Sol Ray-Ban Aviador (Dourado)",
    "SEDEX para Goiânia/GO (R$ 25,00)",
    "https://oticasbrasil.com.br/admin/pedidos",
  ],
};

/* Situações em que o pedido já é venda (pago); só pedidos recentes, para a sincronização do histórico não disparar avisos */
const PAID_STATUSES = new Set(["payment_confirmed", "processing", "shipped", "completed"]);
const SALE_ALERT_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;

/* Parâmetro de modelo da Meta: uma linha só, sem tabulação nem 4+ espaços seguidos */
const oneLine = (value: unknown, max = 900) => {
  const text = String(value ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
  return (text.length > max ? `${text.slice(0, max - 1)}…` : text) || "-";
};

const brl = (value: unknown) => Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const formatPhone = (phone: unknown) => {
  const digits = String(phone ?? "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return digits || "não informado";
};

const SHIPPING_NAMES: Record<string, string> = { pac: "PAC", sedex: "SEDEX", sedex12: "SEDEX 12", sedex10: "SEDEX 10" };

const saleAlertParams = (order: Record<string, unknown>, customer: Record<string, unknown>) => {
  const address = (order.address && typeof order.address === "object" ? order.address : {}) as Record<string, unknown>;
  const pickup = (address.pickupStore && typeof address.pickupStore === "object" ? address.pickupStore : {}) as Record<string, unknown>;
  const installments = Number(order.installments || 1);
  const payment = order.paymentMethod === "pix" ? "Pix"
    : order.paymentMethod === "boleto" ? "boleto"
      : `cartão${installments > 1 ? ` em ${installments}x` : " à vista"}`;
  const items = (Array.isArray(order.items) ? order.items : []).map((raw) => {
    const item = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const product = (item.product && typeof item.product === "object" ? item.product : {}) as Record<string, unknown>;
    const options = product.selectedOptions && typeof product.selectedOptions === "object"
      ? Object.values(product.selectedOptions as Record<string, unknown>).filter(Boolean).join(", ")
      : "";
    return `${Number(item.quantity || 1)}x ${product.name || item.productId || "produto"}${options ? ` (${options})` : ""}`;
  });
  const delivery = order.deliveryMethod === "boutique"
    ? `Retirada na ${pickup.label || "loja escolhida"}`
    : [
      SHIPPING_NAMES[String(order.shippingService || "")] || "Correios",
      address.city ? `para ${address.city}${address.state ? `/${address.state}` : ""}` : "",
      Number(order.shippingCost) > 0 ? `(${brl(order.shippingCost)})` : "(frete grátis)",
    ].filter(Boolean).join(" ");
  const site = (process.env.ECOMMERCE_SITE_URL || "https://oticasbrasil.com.br").replace(/\/+$/, "");
  return [
    String(order.id || "").slice(0, 8).toUpperCase(),
    oneLine(customer.name || "Cliente", 120),
    formatPhone(customer.phone),
    brl(order.total),
    payment,
    oneLine(items.join("; ") || "-", 700),
    oneLine(delivery, 200),
    `${site}/admin/pedidos`,
  ].map((value) => oneLine(value));
};

/**
 * Avisa a equipe pelo WhatsApp quando um pedido da loja vira venda: só com o pagamento aprovado (Pix pago ou
 * cartão aprovado). Pedido aguardando pagamento, Pix gerado e não pago ou pedido movido à mão sem pagamento não avisam.
 * Uma vez por pedido. Nunca lança erro.
 */
export async function notifyNewSaleToTeam(order: Record<string, unknown>, customer: Record<string, unknown>) {
  const orderId = String(order.id || "");
  if (!orderId || !SALE_ALERT_PHONES.length || !PAID_STATUSES.has(String(order.status || ""))) return;
  if (String(order.paymentStatus || "") !== "paid") return;
  const createdAt = Date.parse(String(order.createdAt || ""));
  if (!Number.isFinite(createdAt) || Date.now() - createdAt > SALE_ALERT_MAX_AGE_MS) return;
  const sourceId = `${orderId}:team_new_sale`;
  try {
    const claim = await prisma.commerceSyncRecord.createMany({
      data: { recordType: "order-notify", sourceId, payload: { status: "enviando" } },
      skipDuplicates: true,
    });
    if (!claim.count) return;
    const save = (payload: Record<string, unknown>) => prisma.commerceSyncRecord.update({
      where: { recordType_sourceId: { recordType: "order-notify", sourceId } },
      data: { payload: { ...payload, at: new Date().toISOString() } as never },
    });

    const list = await ensureOrderTemplates();
    const template = list.find((item) => item.name === SALE_ALERT_TEMPLATE.name && item.language === LANGUAGE && item.status === "APPROVED");
    if (!template) return void await save({ status: "sem_modelo", error: `Modelo ${SALE_ALERT_TEMPLATE.name} ainda não aprovado na Meta.` });

    const params = saleAlertParams(order, customer);
    const failed: { phone: string; error: string }[] = [];
    for (const phone of SALE_ALERT_PHONES) {
      try {
        await sendTemplate(phone, template.name, template.language, params);
      } catch (error) {
        failed.push({ phone, error: (error instanceof Error ? error.message : String(error)).slice(0, 300) });
      }
    }
    await save({ status: failed.length === SALE_ALERT_PHONES.length ? "falhou" : "enviado", ...(failed.length ? { failed } : {}) });
  } catch (error) {
    console.error(`[loja:avisos] nova venda ${orderId}:`, error instanceof Error ? error.message : error);
    await prisma.commerceSyncRecord.update({
      where: { recordType_sourceId: { recordType: "order-notify", sourceId } },
      data: { payload: { status: "falhou", error: (error instanceof Error ? error.message : String(error)).slice(0, 500), at: new Date().toISOString() } },
    }).catch(() => undefined);
  }
}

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

/** Envia lembretes do Pix somente depois de a automação estar habilitada no e-commerce. */
export async function notifyEcommercePixReminder(
  contactId: string,
  order: Record<string, unknown>,
  reminder: keyof typeof PIX_REMINDER_TEMPLATES,
) {
  const orderId = String(order.id || "");
  if (!orderId || !["before", "after"].includes(reminder) || order.paymentMethod !== "pix") return;
  const sourceId = `${orderId}:pix_reminder_${reminder}`;
  try {
    const claim = await prisma.commerceSyncRecord.createMany({
      data: { recordType: "order-notify", sourceId, payload: { status: "enviando" } },
      skipDuplicates: true,
    });
    if (!claim.count) return;
    const save = (status: string, error?: string) => prisma.commerceSyncRecord.update({
      where: { recordType_sourceId: { recordType: "order-notify", sourceId } },
      data: { payload: { status, ...(error ? { error: error.slice(0, 500) } : {}), at: new Date().toISOString() } },
    });

    const contact = await prisma.contact.findUnique({
      where: { id: contactId },
      select: { id: true, name: true, phone: true, invalidWhatsApp: true },
    });
    if (!contact?.phone) return void await save("sem_telefone");
    if (contact.invalidWhatsApp) return void await save("numero_invalido");

    const templateName = PIX_REMINDER_TEMPLATES[reminder];
    const template = (await listTemplates()).find(
      (item) => item.name === templateName && item.language === LANGUAGE && item.status === "APPROVED",
    );
    if (!template) return void await save("sem_modelo", `Modelo ${templateName} ainda não aprovado na Meta.`);

    const firstName = String(contact.name || "").trim().split(/\s+/)[0] || "cliente";
    const shortId = orderId.slice(0, 8).toUpperCase();
    const params = [firstName, shortId];
    const quickReplyPayloads = [
      { index: 0, payload: `pix:${orderId}:paid` },
      { index: 1, payload: `pix:${orderId}:generate` },
    ];
    const result = await sendTemplate(contact.phone, template.name, template.language, params, undefined, [], quickReplyPayloads);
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
    console.error(`[loja:avisos] lembrete Pix ${orderId} (${reminder}):`, error instanceof Error ? error.message : error);
    await prisma.commerceSyncRecord.update({
      where: { recordType_sourceId: { recordType: "order-notify", sourceId } },
      data: { payload: { status: "falhou", error: (error instanceof Error ? error.message : String(error)).slice(0, 500), at: new Date().toISOString() } },
    }).catch(() => undefined);
  }
}
