import { describe, expect, it } from "vitest";
import { formatPhoneIntl } from "@/lib/chat/phone";
import { orderHeadline, rankLabel } from "@/lib/attendants/board";
import { goalFormErrors, goalNumber } from "@/lib/attendants/goal-input";

describe("formatação do detalhe do atendimento", () => {
  it("telefone com DDI no padrão brasileiro", () => {
    expect(formatPhoneIntl("556696193228")).toBe("+55 (66) 9619-3228");
    expect(formatPhoneIntl("5566996193228")).toBe("+55 (66) 99619-3228");
    expect(formatPhoneIntl("(62) 99812-3344")).toBe("+55 (62) 99812-3344");
    expect(formatPhoneIntl("")).toBe("");
    expect(formatPhoneIntl("123")).toBe("123");
  });

  it("linha do pedido com número e VENDEDOR:", () => {
    expect(orderHeadline({ orderNumber: "12345", invoiceNumber: "9", store: "1", seller: "LUIZ HUMBERTO SILVA" })).toBe("Pedido #12345 no VMSet · Loja 1 · VENDEDOR: LUIZ HUMBERTO SILVA");
    expect(orderHeadline({ orderNumber: null, invoiceNumber: "777", store: null, seller: null })).toBe("Pedido #777 no VMSet · Loja — · VENDEDOR: não informado");
    expect(orderHeadline({ orderNumber: null, invoiceNumber: null, store: "2", seller: "ANA" })).toBe("Pedido no VMSet · Loja 2 · VENDEDOR: ANA");
  });

  it("posição do ranking", () => {
    expect([1, 2, 3, 10].map(rankLabel)).toEqual(["1º", "2º", "3º", "10º"]);
  });
});

describe("formulário da meta do atendente", () => {
  const base = { userId: "u1", sales: "", revenue: "", customReward: false, mode: "sale" as const, value: "" };

  it("números em formato brasileiro", () => {
    expect(goalNumber("1.500,50")).toBe(1500.5);
    expect(goalNumber("80.000")).toBe(80000);
    expect(goalNumber("80000.5")).toBe(80000.5);
    expect(goalNumber("")).toBeNull();
    expect(goalNumber("abc")).toBeNaN();
  });

  it("erros por campo antes de enviar", () => {
    expect(goalFormErrors({ ...base, userId: "" }).userId).toBe("Escolha o atendente.");
    expect(goalFormErrors(base).sales).toContain("Defina a meta");
    expect(goalFormErrors({ ...base, sales: "60" })).toEqual({});
    expect(goalFormErrors({ ...base, revenue: "80.000,00" })).toEqual({});
    expect(goalFormErrors({ ...base, sales: "60", customReward: true, mode: "percentage", value: "150" }).reward).toBe("O percentual vai de 0 a 100.");
    expect(goalFormErrors({ ...base, sales: "60", customReward: true, value: "" }).reward).toBe("Informe o valor da premiação.");
  });
});
