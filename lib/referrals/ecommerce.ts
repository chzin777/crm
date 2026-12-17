/**
 * Indicações do site (Indique e ganhe da loja virtual). O site calcula os valores e paga o crédito;
 * o CRM só mostra e usa para não premiar a mesma compra duas vezes.
 */

export const SITE_REFERRAL_STATUSES = ["awaiting_payment", "paid", "released", "used", "expired", "canceled"] as const;
export type SiteReferralStatus = (typeof SITE_REFERRAL_STATUSES)[number];
export const SITE_STATUS_LABELS: Record<SiteReferralStatus, string> = {
  awaiting_payment: "Aguardando pagamento",
  paid: "Pago, crédito a liberar",
  released: "Crédito liberado",
  used: "Crédito usado",
  expired: "Crédito vencido",
  canceled: "Compra cancelada",
};

export type SiteReferralItem = {
  orderId: string; code: string; status: SiteReferralStatus; referrerName: string; referredName: string; products: string[];
  total: number; discount: number; rewardAmount: number; rewardCode: string | null; rewardExpiresAt: string | null; orderedAt: string;
};

/** Crédito liberado que passou da validade: o site não manda aviso no dia, então a situação é vista na hora. */
export const siteStatusNow = (status: string, expiresAt: Date | null, now = new Date()) =>
  (status === "released" && expiresAt && expiresAt < now ? "expired" : status) as SiteReferralStatus;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});
const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const amount = (value: unknown) => Math.max(0, Math.round((Number(value) || 0) * 100) / 100);
const date = (value: unknown) => {
  const parsed = typeof value === "string" ? new Date(value) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
};
const customer = (value: unknown) => {
  const data = record(value);
  return { customerId: uuid.test(String(data.customerId)) ? String(data.customerId) : null, name: text(data.name, 200), phone: text(data.phone, 40) };
};

/** Confere e organiza o evento referral.upsert do site; null quando vier incompleto. */
export function parseSiteReferral(data: Record<string, unknown>) {
  const orderId = String(data.orderId || "");
  const status = String(data.status || "");
  const orderedAt = date(data.createdAt);
  const sentAt = date(data.sentAt);
  if (!uuid.test(orderId) || !(SITE_REFERRAL_STATUSES as readonly string[]).includes(status) || !orderedAt || !sentAt) return null;
  const reward = record(data.reward);
  const referrer = customer(data.referrer);
  const referred = customer(data.referred);
  return {
    referrer,
    referred,
    row: {
      orderId, status, orderedAt, sentAt,
      code: text(data.code, 40),
      referrerName: referrer.name,
      referredName: referred.name,
      referredPhoneDigits: referred.phone.replace(/\D/g, ""),
      products: (Array.isArray(data.products) ? data.products : []).map((item) => text(item, 200)).filter(Boolean).slice(0, 10),
      total: amount(data.total),
      discount: amount(data.discount),
      rewardAmount: amount(reward.amount),
      rewardCode: text(reward.code, 40) || null,
      rewardReleasedAt: date(reward.releasedAt),
      rewardExpiresAt: date(reward.expiresAt),
      rewardUsedAt: date(reward.usedAt),
      paidAt: date(data.paidAt),
    },
  };
}

const DAY_MS = 86_400_000;
const spDay = (value: Date) => value.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

/**
 * A venda do VMSet (dia AAAA-MM-DD) é a compra que já valeu como indicação no site? A compra do site chega ao VMSet
 * depois de paga, com outro número de pedido: vale qualquer venda do mesmo comprador entre o pedido e 3 dias após o pagamento.
 */
export const isSiteReferralSale = (orderDay: string, sites: { orderedAt: Date; paidAt: Date | null }[]) =>
  sites.some((site) => orderDay >= spDay(site.orderedAt) && orderDay <= spDay(new Date((site.paidAt ?? site.orderedAt).getTime() + 3 * DAY_MS)));
