/**
 * Resumo de /campanhas por período (função pura, testada em tests/campaign-overview.test.ts).
 * Os números de cada disparo vêm de campaignMetrics (a mesma fonte do detalhe); aqui só se recorta pelo primeiro
 * envio e se soma, com cada pedido e cada cliente contados uma vez entre todos os disparos.
 */
import { aggregateCampaigns, type AttributedSaleRef } from "@/lib/campaign-attribution";
import { campaignLeaders, type CampaignLeader, type CampaignPerformance } from "@/lib/campaign-leaders";

/** Um disparo (campanha, lote do pipeline ou follow-up) com o funil, o gasto e as vendas atribuídas. */
export type CampaignSnapshot = {
  id: string;
  /** Nome e origem como na lista; null = fora do comparativo (envio individual, aniversariantes, follow-up). */
  label: Pick<CampaignPerformance, "name" | "origin"> | null;
  /** Primeiro envio (ISO): define em qual período o disparo entra. */
  firstSentAt: string | null;
  dispatched: number;
  delivered: number;
  read: number;
  replied: number;
  cost: number;
  orders: number;
  revenue: number;
  windowDays: number;
  sales: AttributedSaleRef[];
};

export type OverviewPeriod = "30" | "90" | "all";
export const OVERVIEW_PERIODS: OverviewPeriod[] = ["30", "90", "all"];
export const parsePeriod = (value: string | null | undefined): OverviewPeriod => (value === "30" || value === "90" ? value : "all");

export type PeriodTotals = {
  campaigns: number;
  funnel: { dispatched: number; delivered: number; read: number; replied: number; converted: number };
  revenue: number;
  orders: number;
  cost: number;
  /** (vendido − gasto) / gasto; null sem gasto. */
  roi: number | null;
  /** Gasto ÷ pedidos; null sem pedido. */
  costPerOrder: number | null;
};

/** Resultado de cada disparo para a lista e o comparativo (todos os períodos). */
export type CampaignResult = CampaignPerformance & { cost: number; roi: number | null; firstSentAt: string | null };

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Disparos cujo primeiro envio cai em [from, to); sem limites, todos. */
export function inPeriod(rows: CampaignSnapshot[], from: Date | null, to: Date | null) {
  return rows.filter((row) => {
    if (!from && !to) return true;
    if (!row.firstSentAt) return false;
    const at = new Date(row.firstSentAt).getTime();
    return (!from || at >= from.getTime()) && (!to || at < to.getTime());
  });
}

export function totalsOf(rows: CampaignSnapshot[]): PeriodTotals {
  const funnel = { dispatched: 0, delivered: 0, read: 0, replied: 0, converted: 0 };
  let cost = 0;
  let campaigns = 0;
  for (const row of rows) {
    if (row.dispatched === 0) continue;
    campaigns += 1;
    funnel.dispatched += row.dispatched;
    funnel.delivered += row.delivered;
    funnel.read += row.read;
    funnel.replied += row.replied;
    cost += row.cost;
  }
  const sales = aggregateCampaigns(rows.filter((row) => row.dispatched > 0).map((row) => row.sales));
  funnel.converted = sales.buyers;
  cost = round2(cost);
  return {
    campaigns,
    funnel,
    revenue: sales.revenue,
    orders: sales.orders,
    cost,
    roi: cost > 0 ? (sales.revenue - cost) / cost : null,
    costPerOrder: sales.orders > 0 && cost > 0 ? round2(cost / sales.orders) : null,
  };
}

export function resultOf(row: CampaignSnapshot): CampaignResult | null {
  if (!row.label || row.dispatched === 0) return null;
  const revenue = round2(row.revenue);
  const cost = round2(row.cost);
  return {
    id: row.id, ...row.label,
    dispatched: row.dispatched, delivered: row.delivered, read: row.read, replied: row.replied,
    orders: row.orders, revenue, cost, roi: cost > 0 ? (revenue - cost) / cost : null, firstSentAt: row.firstSentAt,
  };
}

export type CampaignsOverview = PeriodTotals & {
  period: OverviewPeriod;
  windowDays: number;
  /** Mesmo recorte do período anterior (30 ou 90 dias antes); null em "Tudo". */
  previous: PeriodTotals | null;
  /** Campeã de cada métrica no período. */
  leaders: CampaignLeader[];
  /** Desempenho por campanha do período (comparativo e campeãs). */
  ranking: CampaignPerformance[];
  /** Resultado de cada disparo, de qualquer período: colunas da lista e comparação lado a lado. */
  results: CampaignResult[];
};

export function buildOverview(rows: CampaignSnapshot[], period: OverviewPeriod, now = new Date()): CampaignsOverview {
  const days = period === "all" ? 0 : Number(period);
  const from = days ? new Date(now.getTime() - days * 86_400_000) : null;
  const previousFrom = days && from ? new Date(from.getTime() - days * 86_400_000) : null;
  const current = inPeriod(rows, from, null);
  const results = rows.map(resultOf).filter((row): row is CampaignResult => row !== null);
  const currentIds = new Set(current.map((row) => row.id));
  const ranking: CampaignPerformance[] = results
    .filter((row) => currentIds.has(row.id))
    .map((row) => ({ id: row.id, name: row.name, origin: row.origin, dispatched: row.dispatched, delivered: row.delivered, read: row.read, replied: row.replied, orders: row.orders, revenue: row.revenue }));
  return {
    ...totalsOf(current),
    period,
    windowDays: rows.find((row) => row.dispatched > 0)?.windowDays ?? 0,
    previous: previousFrom && from ? totalsOf(inPeriod(rows, previousFrom, from)) : null,
    leaders: campaignLeaders(ranking),
    ranking,
    results,
  };
}
