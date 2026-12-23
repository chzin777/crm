import { describe, expect, it } from "vitest";
import { buildOrders, parseReturns, type SaleItem } from "@/lib/sales-live/feed";
import { rankLeaders } from "@/lib/sales-live/leaderboard";
import { aggregateMonth, buildYear, changeLabel, summarizeYear, yearPlan, yearStoreLeaders, yearStores, type MonthSales } from "@/lib/sales-live/year";

const sales = (day: string, list: [store: string, amount: number][], returned = 0, campaign = false): MonthSales => {
  const items = list.map(([store, amount], index): SaleItem => ({ id: `${day}${index}`, store, order: String(index), time: "10:00:00", seller: "ANA SILVA", brand: "RAY BAN", description: null, category: null, quantity: 1, amount, date: day }));
  const orders = buildOrders(items, day, { storeLabel: (store) => `Loja ${store}`, fromCrm: (key) => key.startsWith("7-") || campaign, campaignOf: () => (campaign ? "Natal" : null) });
  return aggregateMonth({ orders, returns: parseReturns(returned ? [{ store: "4", date: day, amount: returned }] : [], day), stores: orders.map(({ store, storeLabel }) => ({ store, storeLabel })) });
};

describe("visão Este ano do /vendas/ao-vivo", () => {
  it("planeja meses fechados, ano passado cheio e os mesmos dias do mês atual", () => {
    const plan = yearPlan("2026-12-15");
    expect(plan.closed).toHaveLength(11);
    expect(plan.closed[1]).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(plan.lastYear[11]).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(plan.current).toEqual({ from: "2026-12-01", to: "2026-12-15" });
    expect(plan.lastPartial).toEqual({ from: "2025-12-01", to: "2025-12-15" });
    expect(yearPlan("2026-01-03").closed).toEqual([]);
    expect(yearPlan("2028-02-29").lastPartial.to).toBe("2027-02-28");
    expect(yearPlan("2028-03-01").closed[1].to).toBe("2028-02-29");
  });

  const snapshot = buildYear({
    today: "2026-02-10", cutoff: "15:00", updatedAt: "2026-02-10T18:00:00Z",
    closed: [sales("2026-01-05", [["4", 1000], ["7", 500]], 200)],
    current: sales("2026-02-05", [["4", 300]], 0, true),
    lastPartial: sales("2025-02-05", [["4", 400]]),
    lastYear: Array.from({ length: 12 }, (_, index) => sales(`2025-${String(index + 1).padStart(2, "0")}-05`, [["4", 900]])),
  });

  it("compara só os mesmos dias: mês atual parcial e meses futuros fora do total do ano passado", () => {
    const all = summarizeYear(snapshot, []);
    expect(all).toMatchObject({ revenue: 1600, sales: 1800, returns: 200, orders: 3, ticket: 600, lastFull: 10800 });
    expect(all.last.revenue).toBe(1300);
    expect(all.points[0]).toMatchObject({ status: "closed", revenue: 1300, lastYear: 900 });
    expect(all.points[1]).toMatchObject({ status: "current", revenue: 300, lastYear: 400, lastFull: 900 });
    expect(all.points[2]).toMatchObject({ status: "future", revenue: 0, lastYear: 0, lastFull: 900 });
  });

  it("filtra por WhatsApp e por campanhas (campanha faz parte do WhatsApp; sem devoluções)", () => {
    expect(summarizeYear(snapshot, [], "crm")).toMatchObject({ revenue: 800, orders: 2, returns: 0, last: { revenue: 0 } });
    expect(summarizeYear(snapshot, [], "crm").points.map((point) => point.revenue).slice(0, 3)).toEqual([500, 300, 0]);
    expect(summarizeYear(snapshot, [], "campaign")).toMatchObject({ revenue: 300, orders: 1 });
    expect(summarizeYear(snapshot, ["7"], "campaign").orders).toBe(0);
    expect(yearStores(snapshot, "campaign")[0]).toMatchObject({ store: "4", amount: 300, orders: 1 });
    expect(summarizeYear(snapshot, [], "campaign").sellers.find((cell) => cell.store === "4")).toMatchObject({ amount: 300, orders: 1 });
  });

  it("loja encerrada que só vendeu no ano passado entra no total do ano passado e no ranking", () => {
    const closed = buildYear({
      today: "2026-02-10", cutoff: "15:00", updatedAt: "2026-02-10T18:00:00Z",
      closed: [sales("2026-01-05", [["4", 1000]])],
      current: sales("2026-02-05", [["4", 300]]),
      lastPartial: sales("2025-02-05", [["4", 400]]),
      lastYear: Array.from({ length: 12 }, (_, index) => sales(`2025-${String(index + 1).padStart(2, "0")}-05`, index < 1 ? [["4", 900], ["302", 700]] : [["4", 900]])),
    });
    expect(summarizeYear(closed, []).last.revenue).toBe(2000);
    expect(summarizeYear(closed, ["302"])).toMatchObject({ revenue: 0, last: { revenue: 700 }, lastFull: 700 });
    const row = rankLeaders(yearStoreLeaders(yearStores(closed), 2026)).find((item) => item.key === "302");
    expect(row).toMatchObject({ position: 2, amount: 0, progress: 0 });
    expect(row?.subtitle.replace(/\s/g, " ")).toBe("Sem vendas em 2026 · vendeu R$ 700 em 2025");
  });

  it("filtra por loja e soma loja e vendedor no ano", () => {
    expect(summarizeYear(snapshot, ["7"])).toMatchObject({ revenue: 500, orders: 1, last: { revenue: 0 } });
    expect(yearStores(snapshot).map((store) => [store.store, store.amount, store.lastYear])).toEqual([["4", 1100, 1300], ["7", 500, 0]]);
    expect(snapshot.sellers.find((cell) => cell.store === "4")).toMatchObject({ amount: 1300, orders: 2 });
    expect([changeLabel(110, 100), changeLabel(10, 0), changeLabel(0, 0)]).toEqual(["+10,0%", "Novo", "—"]);
  });
});
