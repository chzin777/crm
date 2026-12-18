import { describe, expect, it } from "vitest";
import { buildGaps, idleSteps, networkGaps, shortagesOf, shortageSteps, type StoreInput } from "@/lib/inteligencia/gaps";

const store = (code: number, over: Partial<StoreInput> = {}): StoreInput => ({
  store: { code, label: `Loja ${code}`, sub: "", region: "GO" },
  gross: 100_000, orders: 100, ordersCmp: 100, customers: 100, recurring: 40, recurringRevenue: 40_000, returned: 5_000, reasons: [], shortages: [], idle: [], ...over,
});

describe("gaps das lojas em /inteligencia", () => {
  it("mede cada gap por mês contra a média global (todas as lojas somadas)", () => {
    const weak = store(3, { gross: 70_000, recurring: 10, recurringRevenue: 7_000, returned: 8_500, reasons: [{ reason: "ARREPENDIMENTO", value: 6_000 }, { reason: null, value: 8_000 }] });
    const { stores, refs } = buildGaps([store(1), store(2), weak], 30, 30, true);
    expect(refs.ticket).toBe(900);
    expect(refs.recurring).toBeCloseTo(0.3);
    expect(refs.returns).toBeCloseTo(18_500 / 270_000);
    expect(stores[0].gaps).toEqual([]);
    expect(stores[2].gaps.map((gap) => [gap.kind, Math.round(gap.value)])).toEqual([["ticket", 20_000], ["recorrencia", 14_000], ["devolucao", 3_704]]);
    expect(stores[2].gaps[0]).toMatchObject({ current: 700, target: 900 });
    expect(stores[2].gaps[2].cause).toBe("Arrependimento do cliente");
  });

  it("queda no número de vendas considera períodos de tamanhos diferentes", () => {
    const same = buildGaps([store(1, { orders: 100, ordersCmp: 50 })], 30, 15, true).stores[0];
    expect(same.gaps.some((gap) => gap.kind === "volume")).toBe(false);
    const drop = buildGaps([store(1, { orders: 100, ordersCmp: 120 })], 30, 30, true).stores[0];
    expect(Math.round(drop.gaps.find((gap) => gap.kind === "volume")!.value)).toBe(20_000);
  });

  it("loja com poucas vendas não vira conclusão de ticket", () => {
    const { stores } = buildGaps([store(1), store(2, { gross: 1_000, orders: 10, ordersCmp: 12 })], 30, 30, true);
    expect(stores[1].gaps).toEqual([]);
  });

  it("a sobra da região não é prometida a duas lojas e a origem fica com 60 dias", () => {
    const base = { region: "GO", brand: "Ray-Ban", category: "ARMACAO" };
    const result = shortagesOf([
      { ...base, store: 1, stock: 0, sold: 10, revenue: 10_000 },
      { ...base, store: 2, stock: 1, sold: 5, revenue: 4_000 },
      { ...base, store: 3, stock: 32, sold: 10, revenue: 10_000 },
      { ...base, store: 4, stock: 0, sold: 1, revenue: 900 },
    ], 30);
    expect(result.get(1)).toEqual([{ brand: "Ray-Ban", category: "ARMACAO", missing: 10, value: 10_000, transfer: 10 }]);
    expect(result.get(2)?.[0]).toMatchObject({ missing: 4, value: 3_200, transfer: 2 });
    expect(result.has(3)).toBe(false);
    expect(result.has(4)).toBe(false);
  });

  it("gap global soma o mesmo tipo nas lojas afetadas e começa pelo maior", () => {
    const { stores, refs } = buildGaps([store(1, { gross: 130_000 }), store(2), store(3, { gross: 80_000 }), store(4, { gross: 90_000 })], 30, 30, true);
    const [main] = networkGaps(stores, refs);
    expect(main).toMatchObject({ kind: "ticket", value: 30_000, current: 850, target: 1000 });
    expect(main.stores.map((item) => item.store.code)).toEqual([3, 4]);
    expect(networkGaps([], refs)).toEqual([]);
  });

  it("solução de estoque diz quanto remanejar, comprar e promover", () => {
    expect(shortageSteps({ missing: 12, transfer: 8 })).toEqual(["Trazer 8 peças de lojas da mesma região que têm sobra.", "Comprar 4 peças: não há sobra na região."]);
    expect(shortageSteps({ missing: 1, transfer: 0 })).toEqual(["Comprar 1 peça: não há sobra na região."]);
    expect(idleSteps({ pieces: 5, elsewhere: 5 })).toEqual(["Mandar 5 peças para lojas da região onde o mesmo modelo vende."]);
  });
});
