import { describe, expect, it } from "vitest";
import { returnRate } from "@/lib/sales-live/feed";

describe("percentual de devoluções no faturamento ao vivo", () => {
  it("divide as devoluções pelas vendas brutas, com uma casa decimal", () => {
    expect(returnRate(100_000, 3_250)).toBe("3,3%");
    expect(returnRate(200, 10)).toBe("5,0%");
  });

  it("não aparece sem devolução ou sem venda no período", () => {
    expect(returnRate(1_000, 0)).toBeNull();
    expect(returnRate(0, 50)).toBeNull();
  });
});
