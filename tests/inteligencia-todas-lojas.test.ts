import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ sql: [] as { text: string; params?: unknown[] }[], inserted: new Map<string, unknown[][]>() }));
const api = vi.hoisted(() => ({ allStores: true as boolean | undefined }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/inteligencia/cache", () => ({ bumpDataVersion: vi.fn(), withLock: vi.fn() }));
vi.mock("@/lib/sales-live/live-db", () => ({
  closedStoreCodes: async () => new Set(["302"]),
  storeLabeler: async () => (store: string) => `Loja ${store}${store === "302" ? " (Encerrada)" : ""}`,
}));
vi.mock("@/lib/inteligencia/db", () => ({
  query: async (text: string) => {
    if (text.includes("FROM inteligencia.loja")) return [4, 302, 2202].map((codigo) => ({ codigo, rotulo: `LJ ${codigo}`, sub: "", regiao: "GO" }));
    if (text.includes("FROM inteligencia.estoque")) return [{ loja: 4 }];
    if (text.startsWith("WITH v AS")) return [{ loja: 4, a: "100", b: "80", oa: "1", ob: "1" }, { loja: 302, a: "0", b: "500", oa: "0", ob: "2" }, { loja: 2202, a: "0", b: "70", oa: "0", ob: "1" }];
    return [{ missing: "0", missing_cmp: "0", first_day: null }];
  },
  transaction: async (work: (c: unknown) => Promise<unknown>) => work({ query: async (text: string, params?: unknown[]) => { db.sql.push({ text, params }); return { rows: [] }; } }),
  insertBatches: async (_c: unknown, table: string, _cols: unknown, rows: unknown[][]) => { db.inserted.set(table, rows); },
}));

const sale = (store: string) => ({ id: `v${store}`, store, order: "1", date: "2025-12-10", cpf: null, brand: "RAY BAN", description: "ARM", category: "ARMACAO", quantity: 1, amount: 500, payment: "PIX" });
const fetchMock = vi.fn(async (url: string) => {
  void url;
  return Response.json({ at: 1, items: [sale("4"), sale("302"), sale("2202")], returns: [], allStores: api.allStores });
});

beforeEach(() => {
  db.sql.length = 0;
  db.inserted.clear();
  api.allStores = true;
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

describe("inteligência: loja que vendeu entra", () => {
  it("grava vendas da encerrada (302) e da 2202, e cadastra as lojas para os relatórios", async () => {
    const { syncSalesPage } = await import("@/lib/inteligencia/sync");
    await syncSalesPage("2025-12-10", "2025-12-10", new Map(), true);
    expect(fetchMock.mock.calls[0][0]).toContain("&all=1");
    expect(db.inserted.get("inteligencia.venda_item")!.map((row) => row[2])).toEqual([4, 302, 2202]);
    expect(db.sql.filter((q) => q.text.includes("INSERT INTO inteligencia.loja")).map((q) => q.params![0])).toEqual([4, 302, 2202]);
    expect(db.inserted.get("inteligencia.sync_dia")).toEqual([["2025-12-10", 3, 0, true]]);
  });

  it("API antiga: não regrava dia já espelhado; dia novo entra marcado para reler", async () => {
    api.allStores = undefined;
    const { syncSalesPage } = await import("@/lib/inteligencia/sync");
    await expect(syncSalesPage("2025-12-10", "2025-12-10", new Map(), true)).rejects.toThrow("todas as lojas");
    expect(db.sql).toHaveLength(0);
    await syncSalesPage("2025-12-10", "2025-12-10", new Map());
    expect(db.inserted.get("inteligencia.sync_dia")![0][3]).toBe(false);
  });

  it("páginas de até 7 dias contíguos, do mais recente ao mais antigo", async () => {
    const { pagesOf, addDays } = await import("@/lib/inteligencia/sync");
    const days = Array.from({ length: 9 }, (_, i) => addDays("2025-12-20", -i));
    expect(pagesOf([...days, "2025-11-01"])).toEqual([["2025-12-14", "2025-12-20"], ["2025-12-12", "2025-12-13"], ["2025-11-01", "2025-11-01"]]);
  });

  it("faturamento soma as encerradas; estoque, compra e gaps só veem lojas em operação", async () => {
    const { revenueReport } = await import("@/lib/inteligencia/reports/revenue");
    const { operatingStoreRefs } = await import("@/lib/inteligencia/reports/common");
    const report = await revenueReport({ from: "2026-12-01", to: "2026-12-10", cmpFrom: "2025-12-01", cmpTo: "2025-12-10", comparison: "ano", days: 10, cmpDays: 10 } as never);
    expect(report.totalCmp).toBe(650);
    expect(report.stores.map((s) => s.label)).toContain("Loja 302 (Encerrada)");
    expect([...(await operatingStoreRefs()).keys()]).toEqual([4]);
  });
});
