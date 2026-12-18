import { describe, expect, it } from "vitest";
import { NO_REASON, reasonLabel, returnsFactor } from "@/lib/inteligencia/return-reasons";

describe("motivos das devoluções em /inteligencia", () => {
  it("traduz o cadastro do VMSet e mantém legível o motivo desconhecido", () => {
    expect(reasonLabel("ERRO DE EMISSAO DE PEDIDO")).toBe("Erro na emissão do pedido");
    expect(reasonLabel("MOTIVO NOVO")).toBe("Motivo novo");
    expect(reasonLabel(null)).toBe(NO_REASON);
  });

  it("soma por motivo, ordena pelo valor do período e calcula o percentual sobre a venda bruta", () => {
    const result = returnsFactor(
      [
        { motivo: "ARREPENDIMENTO", categoria: "LENTES", va: 100, vb: 50, qa: 1, qb: 1 },
        { motivo: "DEFEITO DE FABRICACAO", categoria: "LENTES", va: 80, vb: 0, qa: 1, qb: 0 },
        { motivo: "DEFEITO DE FABRICACAO", categoria: "ARMACAO", va: 220, vb: 10, qa: 2, qb: 1 },
      ],
      [{ motivo: "ARREPENDIMENTO", oa: 1, ob: 1 }, { motivo: "DEFEITO DE FABRICACAO", oa: 2, ob: 1 }],
      { a: 3, b: 2 },
      { a: 4000, b: 600 },
    );
    expect(result.value).toEqual({ a: 400, b: 60 });
    expect(result.rate).toEqual({ a: 0.1, b: 0.1 });
    expect(result.orders).toEqual({ a: 3, b: 2 });
    expect(result.reasons.map((item) => item.reason)).toEqual(["Defeito de fabricação", "Arrependimento do cliente"]);
    expect(result.reasons[0]).toEqual({ reason: "Defeito de fabricação", value: { a: 300, b: 10 }, orders: { a: 2, b: 1 }, qty: { a: 3, b: 1 }, topCategory: "ARMACAO" });
  });

  it("sem devolução nem venda não divide por zero", () => {
    expect(returnsFactor([], [], { a: 0, b: 0 }, { a: 0, b: 0 })).toEqual({ value: { a: 0, b: 0 }, orders: { a: 0, b: 0 }, rate: { a: 0, b: 0 }, reasons: [], comparable: true });
  });

  it("comparação sem motivo no VMSet não vira 'antes R$ 0' nem linha vazia", () => {
    const result = returnsFactor(
      [{ motivo: "ARREPENDIMENTO", categoria: "LENTES", va: 100, vb: 0, qa: 1, qb: 0 }, { motivo: null, categoria: "LENTES", va: 0, vb: 90, qa: 0, qb: 1 }],
      [], { a: 1, b: 1 }, { a: 1000, b: 900 },
    );
    expect(result.comparable).toBe(false);
    expect(result.value.b).toBe(90);
    expect(result.reasons.map((item) => item.reason)).toEqual(["Arrependimento do cliente"]);
  });
});
