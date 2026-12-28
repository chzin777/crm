import { describe, expect, it } from "vitest";
import { filterCells, groupCells, type BrandStockReport } from "@/lib/inteligencia/brand-stock";

const report: BrandStockReport = {
  stockAt: null,
  stores: [
    { code: 4, label: "Loja 4", sub: "", region: "GO" },
    { code: 201, label: "Loja 201", sub: "", region: "DF" },
  ],
  cells: [
    { brand: "RAY BAN", store: 4, category: "ARMACAO", qty: 3, value: 3000 },
    { brand: "RAY BAN", store: 4, category: "OCULOS SOLAR", qty: 2, value: 1800 },
    { brand: "RAY BAN", store: 201, category: "ARMACAO", qty: 1, value: 1000 },
    { brand: "VOGUE", store: 4, category: "ARMACAO", qty: 9, value: 4500 },
  ],
};

describe("estoque por marca", () => {
  it("soma por marca e conta cada loja uma vez só", () => {
    expect(groupCells(report.cells, "brand")).toEqual([
      { key: "VOGUE", qty: 9, value: 4500, spread: 1 },
      { key: "RAY BAN", qty: 6, value: 5800, spread: 2 },
    ]);
  });

  it("soma por loja e conta as marcas", () => {
    expect(groupCells(report.cells, "store")[0]).toEqual({ key: "4", qty: 14, value: 9300, spread: 2 });
  });

  it("filtra por categoria, região, loja e marca", () => {
    expect(filterCells(report, { categories: ["OCULOS SOLAR"] })).toHaveLength(1);
    expect(filterCells(report, { categories: ["ARMACAO"], region: "DF" }).map((c) => c.store)).toEqual([201]);
    expect(filterCells(report, { categories: ["ARMACAO"], store: 4, brand: "VOGUE" })).toHaveLength(1);
  });
});
