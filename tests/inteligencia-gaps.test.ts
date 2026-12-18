import { describe, expect, it } from "vitest";
import { buildGaps, idleStep, median, networkGaps, shortagesOf, shortageStep, type StoreInput } from "@/lib/inteligencia/gaps";

const store = (code: number, over: Partial<StoreInput> = {}): StoreInput => ({
  store: { code, label: `Loja ${code}`, sub: "", region: "GO" },
  gross: 100_000, orders: 100, ordersCmp: 100, customers: 100, recurring: 40, recurringRevenue: 40_000, returned: 5_000, reasons: [], shortages: [], idle: [], ...over,
});

describe("gaps das lojas em /inteligencia", () => {
  it("mediana de lista par, ímpar e vazia", () => {
    expect([median([3, 1, 2]), median([4, 1, 3, 2]), median([])]).toEqual([2, 2.5, 0]);
  });

  it("mede cada gap por mês contra a referência da rede", () => {
    const weak = store(3, { gross: 80_000, recurring: 20, recurringRevenue: 16_000, returned: 8_000, reasons: [{ reason: "ARREPENDIMENTO", value: 6_000 }, { reason: null, value: 2_000 }] });
    const { stores, ticketRef } = buildGaps([store(1), store(2), weak], 30, 30, true);
    expect(ticketRef).toBe(1000);
    expect(stores[0].gaps).toEqual([]);
    const value = Object.fromEntries(stores[2].gaps.map((gap) => [gap.kind, Math.round(gap.value)]));
    expect(value).toEqual({ ticket: 20_000, recorrencia: 16_000, devolucao: 4_000 });
    expect(stores[2].gaps[0].kind).toBe("ticket");
    expect(stores[2].gaps.find((gap) => gap.kind === "devolucao")?.why).toContain("arrependimento do cliente");
  });

  it("queda no número de vendas considera períodos de tamanhos diferentes", () => {
    const same = buildGaps([store(1, { orders: 100, ordersCmp: 50 })], 30, 15, true).stores[0];
    expect(same.gaps.some((gap) => gap.kind === "volume")).toBe(false);
    const drop = buildGaps([store(1, { orders: 100, ordersCmp: 120 })], 30, 30, true).stores[0];
    expect(Math.round(drop.gaps.find((gap) => gap.kind === "volume")!.value)).toBe(20_000);
  });

  it("loja com poucas vendas não vira referência nem conclusão de ticket", () => {
    const { stores, ticketRef } = buildGaps([store(1), store(2, { gross: 1_000, orders: 10, ordersCmp: 12 })], 30, 30, true);
    expect(ticketRef).toBe(1000);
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

  it("gap da rede soma o mesmo tipo e começa pelo maior", () => {
    const { stores, ...refs } = buildGaps([store(1), store(2), store(3, { gross: 80_000, returned: 4_000 }), store(4, { gross: 90_000, returned: 9_000 }), store(5)], 30, 30, true);
    const network = networkGaps(stores, refs);
    expect(network[0]).toMatchObject({ kind: "ticket", value: 30_000 });
    expect(network[0].stores.map((item) => item.code)).toEqual([3, 4]);
    expect(networkGaps([], refs)).toEqual([]);
  });

  it("solução de estoque diz quanto remanejar, comprar e promover", () => {
    expect(shortageStep({ missing: 12, transfer: 8 })).toBe("Trazer 8 peças de lojas da região que têm sobra e comprar 4 peças.");
    expect(shortageStep({ missing: 1, transfer: 0 })).toBe("Comprar 1 peça: nenhuma loja da região tem sobra.");
    expect(idleStep({ pieces: 5, elsewhere: 5 })).toBe("Mandar 5 peças para lojas da região onde o mesmo modelo vende.");
  });
});
