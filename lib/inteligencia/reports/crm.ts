import "server-only";
import { addDays, brDay } from "@/lib/br-time";
import { query } from "@/lib/inteligencia/db";
import { classifyOrders, CONVERSATION_DAYS, phoneKey, shareOf, TREND_WEEKS, upliftOf, WINDOW_DAYS, type CampaignRow, type CrmPotential, type PotentialInbound, type PotentialOrder, type PotentialTouch } from "@/lib/inteligencia/crm-potential";
import { getMetaPricing } from "@/lib/meta-pricing";
import { prisma } from "@/lib/prisma";
import { baseCampaignId } from "@/lib/sales-live/campaign";

/** Maior janela de atribuição que uma campanha pode ter. */
const MAX_WINDOW = 90;
const TOP_CAMPAIGNS = 8;
/** Depois deste número de dias o público de um envio já completou a janela de comparação. */
const UPLIFT_DAYS = 8;

const DELIVERED = `cm."sentAt" IS NOT NULL AND cm.status::text <> 'failed' AND (cm."deliveredAt" IS NOT NULL OR cm."readAt" IS NOT NULL OR cm."repliedAt" IS NOT NULL)`;
// As datas do CRM são timestamp em UTC, sem fuso: o fuso vai explícito para não depender do relógio do servidor.
const brDayOf = (column: string) => `(${column} AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo')::date`;
/** Mesmas lojas do /vendas/ao-vivo (ver SALES_LIVE_STORE_FILTER em lib/campaign-metrics). */
const STORES = `COALESCE(CASE WHEN s.store ~ '^[0-9]{1,9}$' THEN s.store::bigint END NOT BETWEEN 100 AND 199
  AND CASE WHEN s.store ~ '^[0-9]{1,9}$' THEN s.store::bigint END NOT BETWEEN 1000 AND 2999, true)`;

type OrderRow = { day: string; amount: number; seen: Date | null; phone: string | null; cpf: string | null; recurring: boolean };

/** Pedidos do ERP (sem itens devolvidos) com a identidade do comprador. */
const loadOrders = (from: string, to: string) =>
  query<OrderRow>(
    `WITH o AS (
       SELECT s."sourceKey" AS sk, s."orderDate" AS d, sum(s.amount)::float8 AS amount, min(s."syncedAt") AS seen
       FROM "VmsetSale" s
       WHERE s.type = 'Venda' AND s."orderDate" BETWEEN $1::date AND $2::date AND ${STORES}
         AND NOT EXISTS (SELECT 1 FROM "VmsetSale" r WHERE r.type = 'Devolucao Cliente' AND r."sourceKey" = s."sourceKey"
           AND r."orderDate" = s."orderDate" AND r."orderNumber" = s."orderNumber" AND r."productCode" = s."productCode")
       GROUP BY s."sourceKey", s.store, s."orderNumber", s."orderDate"
     )
     SELECT to_char(o.d, 'YYYY-MM-DD') AS day, COALESCE(o.amount, 0) AS amount, o.seen, c."phoneDigits" AS phone, NULLIF(c."cpfDigits", '') AS cpf,
       EXISTS (SELECT 1 FROM "VmsetSale" p WHERE p.type = 'Venda' AND p."sourceKey" = o.sk AND p."orderDate" < o.d) AS recurring
     FROM o LEFT JOIN "Contact" c ON c."sourceKey" = o.sk`,
    [from, to],
  );

const loadTouches = (since: string, phones: string[], cpfs: string[]) =>
  query<{ campaign: string; sent: Date; phone: string | null; cpf: string | null }>(
    `WITH m AS MATERIALIZED (
       SELECT cm."campaignId", cm."sentAt", cm."contactId", regexp_replace(cm.phone, '[^0-9]', '', 'g') AS d
       FROM "CampaignMessage" cm WHERE cm."sentAt" >= $1::date AND ${DELIVERED}
     ), n AS MATERIALIZED (
       SELECT "campaignId", "sentAt", "contactId", CASE WHEN length(d) >= 12 AND d LIKE '55%' THEN substr(d, 3) ELSE d END AS d FROM m
     ), p AS MATERIALIZED (
       SELECT "campaignId", "sentAt", "contactId", CASE WHEN length(d) >= 10 THEN substr(d, 1, 2) || right(d, 8) END AS pkey FROM n
     ), k AS MATERIALIZED (SELECT id, "cpfDigits" AS cpf FROM "Contact" WHERE "cpfDigits" IN (SELECT unnest($3::text[])))
     SELECT p."campaignId" AS campaign, p."sentAt" AT TIME ZONE 'UTC' AS sent, p.pkey AS phone, k.cpf
     FROM p LEFT JOIN k ON k.id = p."contactId" WHERE p.pkey IN (SELECT unnest($2::text[])) OR k.cpf IS NOT NULL`,
    [since, phones, cpfs],
  );

const loadInbound = (since: string) =>
  query<{ phone: string | null; cpf: string | null; days: string[] }>(
    `SELECT c."phoneDigits" AS phone, NULLIF(c."cpfDigits", '') AS cpf, array_agg(DISTINCT to_char(${brDayOf(`m."createdAt"`)}, 'YYYY-MM-DD')) AS days
     FROM "ChatMessage" m JOIN "ChatConversation" v ON v.id = m."conversationId" JOIN "Contact" c ON c.id = v."contactId"
     WHERE m.author::text = 'customer' AND m."createdAt" >= $1::date
     GROUP BY c.id`,
    [since],
  );

/** Compradores em 8 dias: depois do primeiro envio × logo antes dele × um mês antes (mesmas pessoas). */
const loadUplift = (since: string, until: string) =>
  query<{ after: number; just_before: number; month_before: number }>(
    `WITH b AS MATERIALIZED (
       SELECT c."sourceKey" AS sk, min(${brDayOf(`cm."sentAt"`)}) AS d
       FROM "CampaignMessage" cm JOIN "Contact" c ON c.id = cm."contactId" WHERE ${DELIVERED} GROUP BY 1
     ), s AS MATERIALIZED (
       SELECT DISTINCT v."sourceKey" AS sk, v."orderDate" AS d FROM "VmsetSale" v WHERE v.type = 'Venda' AND v."orderDate" >= $1::date - 40
     )
     SELECT count(DISTINCT b.sk) FILTER (WHERE s.d BETWEEN b.d AND b.d + 7)::int AS after,
       count(DISTINCT b.sk) FILTER (WHERE s.d BETWEEN b.d - 8 AND b.d - 1)::int AS just_before,
       count(DISTINCT b.sk) FILTER (WHERE s.d BETWEEN b.d - 38 AND b.d - 31)::int AS month_before
     FROM b JOIN s ON s.sk = b.sk WHERE b.d BETWEEN $1::date AND $2::date`,
    [since, until],
  );

async function campaignCatalog() {
  const row = await prisma.crmWorkspaceData.findUnique({ where: { key: "campaigns" }, select: { value: true } });
  const list = Array.isArray(row?.value) ? (row.value as unknown as { id: string; nome?: string; attributionWindowDays?: unknown }[]) : [];
  return new Map(list.map((item) => {
    const days = Number(item.attributionWindowDays);
    return [item.id, { name: item.nome?.trim() || null, window: Number.isFinite(days) && days >= 1 ? Math.min(MAX_WINDOW, Math.round(days)) : null }];
  }));
}

/** Sempre a rede inteira e os 30 dias até ontem (o dia de hoje ainda está acontecendo). */
export async function crmPotentialReport(today = brDay()): Promise<CrmPotential> {
  const to = addDays(today, -1);
  const from = addDays(to, -(WINDOW_DAYS - 1));
  const trendFrom = addDays(to, -(TREND_WEEKS * 7 - 1));

  const [orderRows, catalog, pricing] = await Promise.all([loadOrders(trendFrom, to), campaignCatalog(), getMetaPricing()]);
  const orders: PotentialOrder[] = orderRows.map((row) => ({ day: row.day, amount: Number(row.amount), firstSeen: row.seen, phone: phoneKey(row.phone), cpf: row.cpf, recurring: row.recurring }));
  const unique = (values: (string | null)[]) => [...new Set(values.filter((value): value is string => !!value))];

  const [touchRows, inboundRows, [messages], [base], [reach], [first], uplift, delivered] = await Promise.all([
    loadTouches(addDays(trendFrom, -MAX_WINDOW), unique(orders.map((o) => o.phone)), unique(orders.map((o) => o.cpf))),
    loadInbound(addDays(trendFrom, -CONVERSATION_DAYS)),
    query<CrmPotential["messages"]>(
      `SELECT count(*) FILTER (WHERE cm."sentAt" IS NOT NULL OR cm.status::text = 'failed')::int AS attempted, count(*) FILTER (WHERE ${DELIVERED})::int AS delivered,
         count(*) FILTER (WHERE ${DELIVERED} AND (cm."readAt" IS NOT NULL OR cm."repliedAt" IS NOT NULL))::int AS read,
         count(*) FILTER (WHERE ${DELIVERED} AND cm."repliedAt" IS NOT NULL)::int AS replied, count(*) FILTER (WHERE cm.status::text = 'failed')::int AS failed
       FROM "CampaignMessage" cm WHERE ${brDayOf(`COALESCE(cm."sentAt", cm."createdAt")`)} BETWEEN $1::date AND $2::date`,
      [from, to],
    ),
    query<{ n: number }>(`SELECT count(*)::int AS n FROM "Contact" WHERE length("phoneDigits") >= 10 AND NOT "marketingOptOut" AND NOT "invalidWhatsApp"`),
    query<{ n: number }>(`SELECT count(DISTINCT cm."contactId")::int AS n FROM "CampaignMessage" cm WHERE ${DELIVERED}`),
    query<{ day: string | null }>(`SELECT to_char(${brDayOf(`min(m."createdAt")`)}, 'YYYY-MM-DD') AS day FROM "ChatMessage" m WHERE m.author::text = 'customer'`),
    loadUplift(addDays(to, -(MAX_WINDOW - 1)), addDays(today, -UPLIFT_DAYS)),
    query<{ campaign: string; n: number }>(
      `SELECT cm."campaignId" AS campaign, count(*)::int AS n FROM "CampaignMessage" cm WHERE ${DELIVERED} AND ${brDayOf(`cm."sentAt"`)} BETWEEN $1::date AND $2::date GROUP BY 1`,
      [trendFrom, to],
    ),
  ]);

  const touches: PotentialTouch[] = touchRows.map((row) => ({ campaignId: baseCampaignId(row.campaign), sentAt: new Date(row.sent), phone: row.phone, cpf: row.cpf }));
  const inbound: PotentialInbound[] = inboundRows.map((row) => ({ phone: phoneKey(row.phone), cpf: row.cpf, days: row.days }));
  const origins = classifyOrders(orders, touches, inbound, (id) => catalog.get(id)?.window ?? pricing.conversionWindowDays);

  const rows = new Map<string, CampaignRow>();
  const rowOf = (id: string) => {
    const name = catalog.get(id)?.name ?? (id.startsWith("bulk:") ? "Envios em massa avulsos" : "Outras campanhas");
    const row = rows.get(name) ?? { name, delivered: 0, orders: 0, revenue: 0 };
    rows.set(name, row);
    return row;
  };
  for (const item of delivered) rowOf(baseCampaignId(item.campaign)).delivered += item.n;
  origins.forEach((origin, i) => {
    if (!origin.campaignId) return;
    const row = rowOf(origin.campaignId);
    row.orders += 1;
    row.revenue += orders[i].amount;
  });

  return {
    from,
    to,
    updatedAt: new Date().toISOString(),
    historySince: first?.day ?? null,
    current: shareOf(orders, origins, from, to),
    previous: shareOf(orders, origins, addDays(from, -WINDOW_DAYS), addDays(from, -1)),
    weeks: Array.from({ length: TREND_WEEKS }, (_, i) => {
      const start = addDays(trendFrom, i * 7);
      const week = shareOf(orders, origins, start, addDays(start, 6));
      return { from: start, to: addDays(start, 6), campaign: week.revenue > 0 ? week.campaign / week.revenue : 0, conversation: week.revenue > 0 ? week.conversation / week.revenue : 0 };
    }),
    messages,
    reachable: base.n,
    reached: reach.n,
    messageCost: pricing.marketing,
    uplift: uplift[0] ? upliftOf({ after: uplift[0].after, justBefore: uplift[0].just_before, monthBefore: uplift[0].month_before }) : null,
    campaigns: [...rows.values()].sort((a, b) => b.revenue - a.revenue || b.delivered - a.delivered).slice(0, TOP_CAMPAIGNS),
  };
}
