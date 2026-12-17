import "server-only";
import { randomBytes } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { addAudit, addSystemMessage } from "@/lib/chat/conversation";
import { phoneVariants } from "@/lib/chat/phone";
import { recordDispatchInChat, renderTemplateText } from "@/lib/chat/dispatch-history";
import { getConnectedNumber, listTemplates, sendTemplate } from "@/lib/meta-whatsapp";
import { publicBaseUrl } from "@/lib/tracked-links";
import {
  benefitText, campaignIsLive, CONVERTED_STATUSES, eligibleAmount, extractReferralCode, firstName, isSelfReferral, notifyParams,
  OPEN_STATUSES, phoneKey, prefilledMessage, templateVariableCount, type SaleItem,
} from "@/lib/referrals/shared";
import { isSiteReferralSale } from "@/lib/referrals/ecommerce";

/**
 * Indicação Premiada: link por cliente (domínio principal em /i/<código> ou subdomínio próprio via REFERRAL_BASE_URL),
 * captura do [REF:CÓDIGO] na primeira mensagem do WhatsApp, validação da compra no espelho do VMSet e prêmios.
 */

export class ReferralError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

type Campaign = Prisma.ReferralCampaignGetPayload<object>;

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const randomCode = (length: number) => Array.from(randomBytes(length), (byte) => ALPHABET[byte % ALPHABET.length]).join("");
const DAY_MS = 86_400_000;
const spDay = (date: Date) => date.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const dateOnly = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);
const num = (value: Prisma.Decimal | number | null | undefined) => (value === null || value === undefined ? null : Number(value));

/** Compras deste comprador que já valeram como indicação no site (o prêmio saiu por lá). */
const sitePurchases = async (contactIds: string[], phones: string[]) =>
  prisma.ecommerceReferral.findMany({
    where: { status: { not: "canceled" }, OR: [{ referredContactId: { in: contactIds } }, { referredPhoneDigits: { in: phones } }] },
    select: { orderedAt: true, paidAt: true },
  });

/** Base dos links: subdomínio dedicado (ex.: https://indique.oticasbrasil.com.br) ou o CRM em /i. */
export const referralBaseUrl = () => (process.env.REFERRAL_BASE_URL || `${publicBaseUrl()}/i`).replace(/\/+$/, "");
export const referralLink = (code: string) => `${referralBaseUrl()}/${code}`;

let cachedNumber: { value: string; at: number } | null = null;
/** WhatsApp da loja que recebe os indicados: REFERRAL_WHATSAPP_NUMBER ou o número conectado na Meta. */
export async function storeWhatsappNumber() {
  const fromEnv = (process.env.REFERRAL_WHATSAPP_NUMBER ?? "").replace(/\D/g, "");
  if (fromEnv) return fromEnv;
  if (cachedNumber && Date.now() - cachedNumber.at < 6 * 3_600_000) return cachedNumber.value;
  const connected = ((await getConnectedNumber().catch(() => null)) ?? "").replace(/\D/g, "");
  if (connected) cachedNumber = { value: connected, at: Date.now() };
  return connected || null;
}

export function whatsappUrl(number: string, text: string) {
  return `https://api.whatsapp.com/send/?phone=${number}&text=${encodeURIComponent(text)}&type=phone_number&app_absent=0`;
}

export const benefitOf = (campaign: Campaign, side: "referrer" | "referred") =>
  side === "referrer"
    ? benefitText(campaign.referrerBenefitType, num(campaign.referrerBenefitValue), campaign.referrerBenefitDescription)
    : benefitText(campaign.referredBenefitType, num(campaign.referredBenefitValue), campaign.referredBenefitDescription);

export const isLive = (campaign: Campaign, now = new Date()) =>
  campaignIsLive({ isActive: campaign.isActive, startsAt: dateOnly(campaign.startsAt), endsAt: dateOnly(campaign.endsAt) }, spDay(now));

/** Código do cliente na campanha (criado na primeira vez; o mesmo cliente sempre recebe o mesmo link). */
export async function getOrCreateCode(campaignId: string, contactId: string, by: string | null) {
  const existing = await prisma.referralCode.findUnique({ where: { campaignId_referrerContactId: { campaignId, referrerContactId: contactId } } });
  if (existing) return existing;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      return await prisma.referralCode.create({ data: { code: randomCode(8), campaignId, referrerContactId: contactId, createdBy: by } });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
      const raced = await prisma.referralCode.findUnique({ where: { campaignId_referrerContactId: { campaignId, referrerContactId: contactId } } });
      if (raced) return raced;
    }
  }
  throw new ReferralError("Não foi possível gerar o código agora.", 500);
}

/** Abre o link público: registra o clique (sem travar o redirecionamento) e devolve o que a página precisa. */
export async function resolvePublicCode(code: string) {
  const row = await prisma.referralCode.findUnique({ where: { code: code.toUpperCase() }, include: { campaign: true } });
  if (!row) return null;
  const referrer = await prisma.contact.findUnique({ where: { id: row.referrerContactId }, select: { name: true } });
  return { row, campaign: row.campaign, referrerName: referrer?.name ?? "" };
}

export async function registerClick(codeId: string, campaignId: string, meta: { source: string; userAgent: string; referer: string; host: string }) {
  await prisma.$transaction([
    prisma.referralClick.create({ data: { codeId, campaignId, source: meta.source.slice(0, 60), userAgent: meta.userAgent.slice(0, 300), referer: meta.referer.slice(0, 300), host: meta.host.slice(0, 120) } }),
    prisma.referralCode.update({ where: { id: codeId }, data: { clicks: { increment: 1 }, lastClickAt: new Date() } }),
  ]);
}

/** Modo formulário: guarda nome e telefone antes de abrir o WhatsApp (indicação nasce como CLICADO). */
export async function captureLead(codeId: string, input: { name: string; phone: string }) {
  const code = await prisma.referralCode.findUnique({ where: { id: codeId }, include: { campaign: true } });
  if (!code) throw new ReferralError("Link inválido.", 404);
  const key = phoneKey(input.phone);
  if (key.length < 10) throw new ReferralError("Informe um WhatsApp com DDD.");
  const existing = await prisma.referral.findFirst({ where: { campaignId: code.campaignId, referredPhone: key } });
  if (existing) return existing;
  return prisma.referral.create({
    data: {
      codeId: code.id, campaignId: code.campaignId, referrerContactId: code.referrerContactId, referredName: input.name.trim().slice(0, 120),
      referredPhone: key, status: "CLICADO", expiresAt: new Date(Date.now() + code.campaign.validityDays * DAY_MS),
    },
  });
}

/**
 * Webhook: mensagem do lead com [REF:CÓDIGO] vincula a conversa ao indicador (uma vez por pessoa e campanha).
 * Autoindicação bloqueada vira CANCELADO com o motivo; campanha fora da vigência só registra o aviso na conversa.
 */
export async function attachReferralFromMessage(conversationId: string, text: string) {
  const code = extractReferralCode(text);
  if (!code) return null;
  const row = await prisma.referralCode.findUnique({ where: { code }, include: { campaign: true } });
  const conversation = await prisma.chatConversation.findUnique({ where: { id: conversationId }, select: { id: true, contactId: true, phone: true, tags: true, contact: { select: { name: true, phone: true, cpf: true } } } });
  if (!row || !conversation) return null;
  const campaign = row.campaign;
  const already = await prisma.referral.findFirst({ where: { campaignId: campaign.id, referredContactId: conversation.contactId } });
  if (already) return already;
  if (!isLive(campaign)) {
    await addSystemMessage(conversationId, `Indicação Premiada: o cliente chegou com o código ${code}, mas a campanha "${campaign.name}" não está vigente. Nenhum prêmio foi vinculado.`).catch(() => undefined);
    return null;
  }
  const referrer = await prisma.contact.findUnique({ where: { id: row.referrerContactId }, select: { id: true, name: true, phone: true, cpf: true } });
  const self = referrer && (referrer.id === conversation.contactId || isSelfReferral(referrer, { phone: conversation.phone, cpf: conversation.contact.cpf }));
  const blocked = !!self && campaign.blockSelfReferral;
  const now = new Date();
  const key = phoneKey(conversation.phone);
  // Formulário preenchido antes: a indicação CLICADO do mesmo telefone vira o lead desta conversa.
  const captured = await prisma.referral.findFirst({ where: { campaignId: campaign.id, referredContactId: null, referredPhone: key } });
  const data = {
    referredContactId: conversation.contactId,
    referredName: captured?.referredName || conversation.contact.name,
    referredPhone: key,
    conversationId,
    status: blocked ? "CANCELADO" : "LEAD_ATENDIDO",
    statusReason: blocked ? "Autoindicação bloqueada (mesmo telefone ou CPF do indicador)" : null,
    leadAt: now,
    expiresAt: new Date(now.getTime() + campaign.validityDays * DAY_MS),
  };
  let referral;
  try {
    referral = captured
      ? await prisma.referral.update({ where: { id: captured.id }, data })
      : await prisma.referral.create({ data: { ...data, codeId: row.id, campaignId: campaign.id, referrerContactId: row.referrerContactId } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return prisma.referral.findFirst({ where: { campaignId: campaign.id, referredContactId: conversation.contactId } });
    throw error;
  }
  const who = referrer?.name ?? "cliente";
  await addSystemMessage(
    conversationId,
    blocked
      ? `Indicação Premiada bloqueada: o código ${code} pertence ao próprio cliente (${who}). Autoindicação não gera prêmio.`
      : `Indicação Premiada ("${campaign.name}"): indicado por ${who}. Prêmio do indicado: ${benefitOf(campaign, "referred")}. Válida até ${referral.expiresAt?.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}.`,
  ).catch(() => undefined);
  if (!blocked && !conversation.tags.includes("indicação")) {
    await prisma.chatConversation.update({ where: { id: conversationId }, data: { tags: { push: "indicação" } } }).catch(() => undefined);
  }
  return referral;
}

/** Indicação do contato (a mais recente) para o selo do /chat. */
export async function referralForContact(contactId: string) {
  const referral = await prisma.referral.findFirst({ where: { referredContactId: contactId }, orderBy: { createdAt: "desc" }, include: { campaign: true } });
  if (!referral) return null;
  const referrer = await prisma.contact.findUnique({ where: { id: referral.referrerContactId }, select: { id: true, name: true, phone: true } });
  return {
    id: referral.id,
    status: referral.status,
    statusReason: referral.statusReason,
    campaignName: referral.campaign.name,
    referrer: referrer ? { id: referrer.id, name: referrer.name, phone: referrer.phone } : null,
    referredPrize: benefitOf(referral.campaign, "referred"),
    referredEligibleItems: referral.campaign.referredEligibleItems,
    referrerPrize: benefitOf(referral.campaign, "referrer"),
    minPurchaseAmount: Number(referral.campaign.minPurchaseAmount),
    expiresAt: referral.expiresAt,
    referredRewardCode: referral.referredRewardCode,
    referredRedeemedAt: referral.referredRedeemedAt,
  };
}

const newRewardCode = (prefix: string) => `${prefix}-${randomCode(6)}`;

/** Gera os códigos dos dois prêmios, respeitando o limite de prêmios do indicador, e avisa o indicador. */
export async function releaseRewards(referralId: string, by = "system") {
  const referral = await prisma.referral.findUnique({ where: { id: referralId }, include: { campaign: true } });
  if (!referral) throw new ReferralError("Indicação não encontrada.", 404);
  if (referral.status !== "CONVERTIDO_VALIDADO") throw new ReferralError("Só compras validadas liberam prêmio.");
  const { campaign } = referral;
  let referrerNote: string | null = null;
  if (campaign.maxRewardsPerReferrer) {
    const earned = await prisma.referral.count({ where: { campaignId: campaign.id, referrerContactId: referral.referrerContactId, referrerRewardCode: { not: null } } });
    if (earned >= campaign.maxRewardsPerReferrer) referrerNote = `Limite de ${campaign.maxRewardsPerReferrer} prêmio(s) por indicador atingido nesta campanha.`;
  }
  let updated = null;
  for (let attempt = 0; attempt < 5 && !updated; attempt += 1) {
    try {
      updated = await prisma.referral.update({
        where: { id: referral.id, status: "CONVERTIDO_VALIDADO" },
        data: { status: "PREMIO_LIBERADO", releasedAt: new Date(), referredRewardCode: newRewardCode("IND"), referrerRewardCode: referrerNote ? null : newRewardCode("PRM"), referrerRewardNote: referrerNote },
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
    }
  }
  if (!updated) throw new ReferralError("Não foi possível gerar os códigos agora.", 500);
  await addAudit({ userId: by === "system" ? null : by, action: "referral.release", targetId: referral.id, after: { referrerRewardCode: updated.referrerRewardCode, referredRewardCode: updated.referredRewardCode } }).catch(() => undefined);
  if (updated.referrerRewardCode) await notifyReferrer(updated.id).catch((error: unknown) => console.error("[indicacoes] aviso ao indicador:", error));
  return updated;
}

/** Aviso ao indicador pelo modelo aprovado da campanha (respeita opt-out e número sem WhatsApp). */
export async function notifyReferrer(referralId: string) {
  const referral = await prisma.referral.findUnique({ where: { id: referralId }, include: { campaign: true } });
  if (!referral?.referrerRewardCode) return { status: "sem_premio" };
  const { campaign } = referral;
  const save = (status: string, error: string | null = null) =>
    prisma.referral.update({ where: { id: referral.id }, data: { notifyStatus: status, notifyError: error?.slice(0, 500) ?? null, ...(status === "enviado" ? { notifiedAt: new Date() } : {}) } }).then(() => ({ status, error }));
  if (!campaign.notifyTemplateName || !campaign.notifyTemplateLanguage) return save("sem_modelo", "A campanha não tem modelo de aviso configurado.");
  const referrer = await prisma.contact.findUnique({ where: { id: referral.referrerContactId }, select: { id: true, name: true, phone: true, marketingOptOut: true, invalidWhatsApp: true } });
  if (!referrer?.phone) return save("sem_telefone", "Indicador sem telefone no cadastro.");
  if (referrer.marketingOptOut) return save("opt_out", "Indicador pediu para não receber mensagens (opt-out).");
  if (referrer.invalidWhatsApp) return save("numero_invalido", "Número do indicador sem WhatsApp.");
  const template = (await listTemplates().catch(() => [])).find((item) => item.name === campaign.notifyTemplateName && item.language === campaign.notifyTemplateLanguage);
  if (!template || template.status !== "APPROVED") return save("falhou", "Modelo de aviso não encontrado ou não aprovado na Meta.");
  const params = notifyParams({ referrerName: referrer.name, referredName: referral.referredName, prize: benefitOf(campaign, "referrer"), code: referral.referrerRewardCode }).slice(0, templateVariableCount(template.body));
  try {
    const result = await sendTemplate(referrer.phone, template.name, template.language, params);
    await recordDispatchInChat({
      contactId: referrer.id, phone: referrer.phone, text: renderTemplateText(template, template.name, params), externalId: result.messages?.[0]?.id ?? null,
      authorName: "Indicação Premiada", template: { name: template.name, language: template.language },
    });
    return save("enviado");
  } catch (error) {
    return save("falhou", error instanceof Error ? error.message : String(error));
  }
}

type SaleRow = { sourceKey: string; store: string; orderNumber: string; orderDay: string; invoiceDay: string | null; productCode: string; category: string; brand: string; amount: number };

/** Compras do indicado no VMSet (mesmo telefone ou CPF em qualquer cadastro), no período da indicação. */
async function purchasesOf(referral: { referredContactId: string | null; referredPhone: string; leadAt: Date | null; createdAt: Date; expiresAt: Date | null }, campaign: Campaign) {
  const contact = referral.referredContactId ? await prisma.contact.findUnique({ where: { id: referral.referredContactId }, select: { phone: true, cpfDigits: true, sourceKey: true } }) : null;
  const phone = contact?.phone || referral.referredPhone;
  const variants = phone ? phoneVariants(phone).map((item) => item.replace(/\D/g, "")).filter((item) => item.length >= 10) : [];
  const cpf = contact?.cpfDigits && contact.cpfDigits.length === 11 ? contact.cpfDigits : null;
  if (!variants.length && !cpf) return [];
  const owners = await prisma.$queryRaw<{ id: string; sourceKey: string }[]>`
    SELECT id, "sourceKey" FROM "Contact" WHERE "phoneDigits" = ANY(${[...new Set(variants)]}::text[]) OR (${cpf}::text IS NOT NULL AND "cpfDigits" = ${cpf})`;
  const keys = owners.map((row) => row.sourceKey);
  if (contact?.sourceKey) keys.push(contact.sourceKey);
  if (!keys.length) return [];
  const from = spDay(referral.leadAt ?? referral.createdAt);
  const until = spDay(referral.expiresAt ?? new Date());
  const invoiced = campaign.requiredOrderStatus === "faturado";
  const rows = await prisma.$queryRaw<SaleRow[]>`
    SELECT COALESCE("sourceKey", '') AS "sourceKey", COALESCE(store, '') AS store, COALESCE("orderNumber", '') AS "orderNumber",
      to_char("orderDate", 'YYYY-MM-DD') AS "orderDay", to_char("invoiceDate", 'YYYY-MM-DD') AS "invoiceDay", COALESCE("productCode", '') AS "productCode",
      COALESCE(upper(trim(category)), '') AS category, COALESCE(upper(trim(brand)), '') AS brand, COALESCE(amount, 0)::float8 AS amount
    FROM "VmsetSale"
    WHERE type = 'Venda' AND "sourceKey" = ANY(${[...new Set(keys)]}::text[]) AND COALESCE("orderNumber", '') <> ''
      AND "orderDate" >= ${from}::date AND "orderDate" <= ${until}::date AND (${invoiced} = false OR "invoiceDate" IS NOT NULL)`;
  if (!rows.length) return [];
  const returns = await prisma.$queryRaw<{ key: string }[]>`
    SELECT COALESCE("sourceKey", '') || '|' || COALESCE("orderNumber", '') || '|' || COALESCE("productCode", '') AS key
    FROM "VmsetSale" WHERE type = 'Devolucao Cliente' AND "sourceKey" = ANY(${[...new Set(keys)]}::text[]) AND "orderDate" >= ${from}::date`;
  const returned = new Set(returns.map((row) => row.key));
  const orders = new Map<string, { reference: string; store: string; day: string; items: SaleItem[] }>();
  for (const row of rows) {
    if (returned.has(`${row.sourceKey}|${row.orderNumber}|${row.productCode}`)) continue;
    const reference = `${row.store}-${row.orderNumber}-${row.orderDay}`;
    const order = orders.get(reference) ?? { reference, store: row.store, day: row.orderDay, items: [] };
    order.items.push({ productCode: row.productCode, category: row.category, brand: row.brand, amount: row.amount });
    orders.set(reference, order);
  }
  // Mesma compra nunca paga prêmio duas vezes: a que já valeu pelo código do site fica de fora
  const site = await sitePurchases([...owners.map((row) => row.id), ...(referral.referredContactId ? [referral.referredContactId] : [])], variants);
  return [...orders.values()].filter((order) => !isSiteReferralSale(order.day, site)).sort((a, b) => a.day.localeCompare(b.day));
}

/** Procura a compra que valida a indicação; validada, libera os prêmios se a campanha for automática. */
export async function validateReferral(referralId: string) {
  const referral = await prisma.referral.findUnique({ where: { id: referralId }, include: { campaign: true } });
  if (!referral || !OPEN_STATUSES.includes(referral.status as never)) return false;
  const { campaign } = referral;
  const minimum = Number(campaign.minPurchaseAmount);
  for (const order of await purchasesOf(referral, campaign)) {
    const amount = eligibleAmount(campaign, order.items);
    if (amount <= 0 || amount < minimum) continue;
    try {
      await prisma.referral.update({
        where: { id: referral.id, status: { in: OPEN_STATUSES } },
        data: { status: "CONVERTIDO_VALIDADO", convertedAt: new Date(), orderReference: order.reference, orderStore: order.store, orderAmount: Math.round(amount * 100) / 100, statusReason: null },
      });
    } catch (error) {
      // Pedido já usado por outra indicação (antifraude): tenta o próximo.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
      throw error;
    }
    if (referral.conversationId) {
      await addSystemMessage(referral.conversationId, `Indicação Premiada: compra validada no VMSet (pedido ${order.reference}, ${amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}).`).catch(() => undefined);
    }
    if (campaign.autoRelease) await releaseRewards(referral.id).catch((error: unknown) => console.error("[indicacoes] liberar prêmios:", error));
    return true;
  }
  return false;
}

/** Rotina: expira, move para "aguardando compra" quem já foi atendido e valida compras no ERP. */
export async function runReferralSync(now = new Date()) {
  const expired = await prisma.referral.updateMany({ where: { status: { in: OPEN_STATUSES }, expiresAt: { lt: now } }, data: { status: "EXPIRADO", statusReason: "Prazo da indicação terminou sem compra válida." } });
  const leads = await prisma.referral.findMany({ where: { status: "LEAD_ATENDIDO", conversationId: { not: null } }, select: { id: true, conversationId: true } });
  let waiting = 0;
  if (leads.length) {
    const attended = await prisma.chatConversation.findMany({ where: { id: { in: leads.map((row) => row.conversationId!) }, OR: [{ assigneeId: { not: null } }, { messages: { some: { author: "agent" } } }] }, select: { id: true } });
    const ids = new Set(attended.map((row) => row.id));
    const move = leads.filter((row) => ids.has(row.conversationId!)).map((row) => row.id);
    if (move.length) waiting = (await prisma.referral.updateMany({ where: { id: { in: move }, status: "LEAD_ATENDIDO" }, data: { status: "AGUARDANDO_COMPRA" } })).count;
  }
  const open = await prisma.referral.findMany({ where: { status: { in: ["LEAD_ATENDIDO", "AGUARDANDO_COMPRA"] }, referredContactId: { not: null } }, select: { id: true }, orderBy: { createdAt: "asc" }, take: 500 });
  let converted = 0;
  for (const row of open) if (await validateReferral(row.id).catch((error: unknown) => (console.error("[indicacoes] validar:", error), false))) converted += 1;
  return { expired: expired.count, waiting, converted };
}

const RUN_EVERY_MS = 10 * 60_000;
let lastRun = 0;
let running: Promise<unknown> | null = null;

/** Relógio do CRM (a cada minuto): valida indicações no máximo a cada 10 min, em segundo plano. */
export function scheduleReferralSync(now = Date.now()) {
  if (running || now - lastRun < RUN_EVERY_MS) return null;
  lastRun = now;
  running = runReferralSync(new Date(now)).finally(() => (running = null));
  return running;
}

/** Baixa do prêmio (entrega do óculos, desconto aplicado...) com usuário e data/hora. */
export async function redeemReward(referralId: string, side: "referrer" | "referred", by: { id: string; name: string }) {
  const referral = await prisma.referral.findUnique({ where: { id: referralId } });
  if (!referral) throw new ReferralError("Indicação não encontrada.", 404);
  if (!["PREMIO_LIBERADO", "PREMIO_RESGATADO"].includes(referral.status)) throw new ReferralError("O prêmio ainda não foi liberado.");
  const code = side === "referrer" ? referral.referrerRewardCode : referral.referredRewardCode;
  if (!code) throw new ReferralError("Este lado não tem prêmio (limite do indicador atingido).");
  if (side === "referrer" ? referral.referrerRedeemedAt : referral.referredRedeemedAt) throw new ReferralError("Prêmio já resgatado.");
  const now = new Date();
  const data = side === "referrer" ? { referrerRedeemedAt: now, referrerRedeemedBy: by.name } : { referredRedeemedAt: now, referredRedeemedBy: by.name };
  const referrerDone = side === "referrer" || !referral.referrerRewardCode || !!referral.referrerRedeemedAt;
  const referredDone = side === "referred" || !!referral.referredRedeemedAt;
  const updated = await prisma.referral.update({ where: { id: referral.id }, data: { ...data, ...(referrerDone && referredDone ? { status: "PREMIO_RESGATADO" } : {}) } });
  await addAudit({ userId: by.id, action: "referral.redeem", targetId: referral.id, after: { side, code, by: by.name, at: now.toISOString() } }).catch(() => undefined);
  return updated;
}

export async function cancelReferral(referralId: string, reason: string, by: { id: string; name: string }) {
  const referral = await prisma.referral.findUnique({ where: { id: referralId } });
  if (!referral) throw new ReferralError("Indicação não encontrada.", 404);
  if (["PREMIO_RESGATADO", "CANCELADO"].includes(referral.status)) throw new ReferralError("Esta indicação não pode mais ser cancelada.");
  const updated = await prisma.referral.update({ where: { id: referral.id }, data: { status: "CANCELADO", statusReason: `${reason} (por ${by.name})`.slice(0, 300) } });
  await addAudit({ userId: by.id, action: "referral.cancel", targetId: referral.id, before: { status: referral.status }, after: { reason } }).catch(() => undefined);
  return updated;
}

/** KPIs do programa (todas as campanhas ou uma). */
export async function referralSummary(campaignId?: string | null) {
  const where = campaignId ? { campaignId } : {};
  const [links, clicks, byStatus, leads] = await Promise.all([
    prisma.referralCode.count({ where }),
    prisma.referralClick.count({ where }),
    prisma.referral.groupBy({ by: ["status"], where, _count: { _all: true } }),
    prisma.referral.count({ where: { ...where, leadAt: { not: null } } }),
  ]);
  const count = (statuses: string[]) => byStatus.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + row._count._all, 0);
  const converted = count(CONVERTED_STATUSES);
  const rewards = await prisma.referral.findMany({ where: { ...where, status: { in: ["PREMIO_LIBERADO", "PREMIO_RESGATADO"] } }, select: { referrerRewardCode: true, referrerRedeemedAt: true, referredRewardCode: true, referredRedeemedAt: true } });
  let pending = 0;
  let redeemed = 0;
  for (const row of rewards) {
    if (row.referrerRewardCode) row.referrerRedeemedAt ? (redeemed += 1) : (pending += 1);
    if (row.referredRewardCode) row.referredRedeemedAt ? (redeemed += 1) : (pending += 1);
  }
  const statusCounts = Object.fromEntries(byStatus.map((row) => [row.status, row._count._all]));
  return { links, clicks, leads, converted, conversionRate: leads ? converted / leads : 0, pendingRewards: pending, redeemedRewards: redeemed, statusCounts };
}

/** Contatos (indicador e indicado) por id, para as listas. */
export async function contactNames(ids: (string | null)[]) {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (!unique.length) return new Map<string, { name: string; phone: string | null }>();
  const rows = await prisma.contact.findMany({ where: { id: { in: unique } }, select: { id: true, name: true, phone: true } });
  return new Map(rows.map((row) => [row.id, { name: row.name, phone: row.phone }]));
}

export { prefilledMessage, firstName, CONVERTED_STATUSES };
