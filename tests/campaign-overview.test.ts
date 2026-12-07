import { describe, expect, it } from "vitest";
import { buildOverview, inPeriod, parsePeriod, totalsOf, type CampaignSnapshot } from "@/lib/campaign-overview";

const now = new Date("2026-12-07T12:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
const snap = (id: string, days: number, extra: Partial<CampaignSnapshot> = {}): CampaignSnapshot => ({
  id, label: { name: id, origin: "Campanha" }, firstSentAt: daysAgo(days),
  dispatched: 100, delivered: 90, read: 60, replied: 10, cost: 50, orders: 0, revenue: 0, windowDays: 7, sales: [], ...extra,
});

describe("campaign overview", () => {
  it("parses the period with 'all' as the default", () => {
    expect(parsePeriod("30")).toBe("30");
    expect(parsePeriod("90")).toBe("90");
    expect(parsePeriod("abc")).toBe("all");
    expect(parsePeriod(null)).toBe("all");
  });

  it("splits campaigns by the first send", () => {
    const rows = [snap("a", 5), snap("b", 40), snap("c", 100)];
    expect(inPeriod(rows, new Date(daysAgo(30)), null).map((row) => row.id)).toEqual(["a"]);
    expect(inPeriod(rows, new Date(daysAgo(60)), new Date(daysAgo(30))).map((row) => row.id)).toEqual(["b"]);
    expect(inPeriod(rows, null, null)).toHaveLength(3);
  });

  it("counts each order and buyer once across campaigns", () => {
    const sale = { buyerKey: "x", orderKey: "1-10", valor: 500 };
    const totals = totalsOf([snap("a", 1, { sales: [sale], orders: 1, revenue: 500 }), snap("b", 2, { sales: [sale], orders: 1, revenue: 500 })]);
    expect(totals.revenue).toBe(500);
    expect(totals.orders).toBe(1);
    expect(totals.funnel.converted).toBe(1);
    expect(totals.cost).toBe(100);
    expect(totals.roi).toBe(4);
    expect(totals.costPerOrder).toBe(100);
  });

  it("compares with the previous period and keeps results of every campaign", () => {
    const rows = [snap("a", 5), snap("b", 40), snap("hidden", 3, { label: null })];
    const overview = buildOverview(rows, "30", now);
    expect(overview.campaigns).toBe(2);
    expect(overview.previous?.campaigns).toBe(1);
    expect(overview.ranking.map((row) => row.id)).toEqual(["a"]);
    expect(overview.results.map((row) => row.id)).toEqual(["a", "b"]);
    expect(buildOverview(rows, "all", now).previous).toBeNull();
  });

  it("has no ROI or cost per order without cost", () => {
    const totals = totalsOf([snap("a", 1, { cost: 0 })]);
    expect(totals.roi).toBeNull();
    expect(totals.costPerOrder).toBeNull();
  });
});
