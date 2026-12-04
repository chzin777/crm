import { describe, expect, it } from "vitest";
import { campaignLeaders, percentOf, rankCampaigns, type CampaignPerformance } from "@/lib/campaign-leaders";

const row = (id: string, values: Partial<CampaignPerformance>): CampaignPerformance => ({
  id, name: id, origin: "Campanha", dispatched: 0, delivered: 0, read: 0, replied: 0, orders: 0, revenue: 0, ...values,
});

describe("campeãs das campanhas", () => {
  const rows = [
    row("Black Friday", { dispatched: 1000, delivered: 950, read: 600, replied: 80, orders: 12, revenue: 5400 }),
    row("Dia das Mães", { dispatched: 400, delivered: 390, read: 350, replied: 120, orders: 15, revenue: 3200 }),
    row("Lentes", { dispatched: 2000, delivered: 1990, read: 300, replied: 10, orders: 0, revenue: 0 }),
  ];

  it("aponta a líder de cada pergunta com a segunda colocada", () => {
    const leaders = Object.fromEntries(campaignLeaders(rows).map((leader) => [leader.metric, leader]));
    expect(leaders.orders.winner?.name).toBe("Dia das Mães");
    expect(leaders.orders.runnerUp?.name).toBe("Black Friday");
    expect(leaders.revenue.winner?.name).toBe("Black Friday");
    expect(leaders.replied.winner?.name).toBe("Dia das Mães");
    expect(leaders.read.winner?.name).toBe("Black Friday");
    expect(leaders.delivered.winner?.name).toBe("Lentes");
    expect(leaders.delivered.winner?.rate).toBeCloseTo(99.5);
    expect(leaders.orders.winner?.rate).toBeNull();
  });

  it("sem dados (ou só zeros) não elege campeã nem divide por zero", () => {
    expect(campaignLeaders([]).every((leader) => leader.winner === null)).toBe(true);
    expect(campaignLeaders([row("Vazia", {})]).every((leader) => leader.winner === null)).toBe(true);
    expect(percentOf(5, 0)).toBeNull();
    expect(percentOf(Number.NaN, 10)).toBeNull();
    const onlySent = campaignLeaders([row("Só enviada", { dispatched: 10 })]);
    expect(onlySent.find((leader) => leader.metric === "delivered")?.winner).toBeNull();
  });

  it("empate na métrica é decidido pelo faturamento e campanhas zeradas ficam fora do ranking", () => {
    const tied = [row("A", { orders: 3, revenue: 100 }), row("B", { orders: 3, revenue: 900 }), row("C", {})];
    expect(rankCampaigns(tied, "orders").map((item) => item.name)).toEqual(["B", "A"]);
  });
});
