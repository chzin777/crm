/**
 * Campeãs das campanhas (/campanhas): qual disparo mais vendeu, faturou, foi respondido, lido e entregue.
 * Função pura (testada em tests/campaign-leaders.test.ts); os números vêm de campaignMetrics, a mesma fonte do detalhe.
 */
export type CampaignPerformance = {
  id: string;
  name: string;
  origin: "Campanha" | "Pipeline";
  dispatched: number;
  delivered: number;
  read: number;
  replied: number;
  orders: number;
  revenue: number;
};

export type LeaderMetric = "orders" | "revenue" | "replied" | "read" | "delivered";

export type CampaignLeader = {
  metric: LeaderMetric;
  /** null quando nenhuma campanha tem valor acima de zero nessa métrica. */
  winner: { id: string; name: string; origin: CampaignPerformance["origin"]; value: number; rate: number | null; base: number } | null;
  runnerUp: { name: string; value: number } | null;
};

/** Parte ÷ base em %, sem divisão por zero (base 0 → null). */
export const percentOf = (part: number, base: number) => (base > 0 && Number.isFinite(part) ? Math.min(100, (part / base) * 100) : null);

const RATE_BASE: Record<LeaderMetric, ((row: CampaignPerformance) => number) | null> = {
  orders: null,
  revenue: null,
  replied: (row) => row.delivered,
  read: (row) => row.delivered,
  delivered: (row) => row.dispatched,
};

/** Desempate: a métrica principal, depois faturamento, depois o maior público. */
const TIEBREAK: Record<LeaderMetric, LeaderMetric[]> = {
  orders: ["revenue", "replied"],
  revenue: ["orders", "replied"],
  replied: ["read", "orders"],
  read: ["delivered", "replied"],
  delivered: ["read", "replied"],
};

export const LEADER_METRICS: LeaderMetric[] = ["orders", "revenue", "replied", "read", "delivered"];

const valueOf = (row: CampaignPerformance, metric: LeaderMetric) => {
  const value = row[metric];
  return Number.isFinite(value) ? value : 0;
};

export function rankCampaigns(rows: CampaignPerformance[], metric: LeaderMetric): CampaignPerformance[] {
  const keys = [metric, ...TIEBREAK[metric]];
  return rows
    .filter((row) => valueOf(row, metric) > 0)
    .sort((a, b) => {
      for (const key of keys) {
        const diff = valueOf(b, key) - valueOf(a, key);
        if (diff !== 0) return diff;
      }
      return a.name.localeCompare(b.name, "pt-BR");
    });
}

export function campaignLeaders(rows: CampaignPerformance[]): CampaignLeader[] {
  return LEADER_METRICS.map((metric) => {
    const [first, second] = rankCampaigns(rows, metric);
    if (!first) return { metric, winner: null, runnerUp: null };
    const base = RATE_BASE[metric]?.(first) ?? 0;
    return {
      metric,
      winner: { id: first.id, name: first.name, origin: first.origin, value: valueOf(first, metric), rate: RATE_BASE[metric] ? percentOf(valueOf(first, metric), base) : null, base },
      runnerUp: second ? { name: second.name, value: valueOf(second, metric) } : null,
    };
  });
}
