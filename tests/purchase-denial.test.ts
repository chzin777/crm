import { describe, expect, it } from "vitest";
import { cpfCheckNote, denialKey, deniesPurchase, DENIAL_CPF_REPLY, DENIAL_REPLY } from "@/lib/purchase-denial";

describe("cliente não reconhece a compra da pesquisa", () => {
  it.each(["eu nao comprei nada aí...", "oi\neu nao comprei nada aí...", "Nunca comprei com vocês", "não fiz nenhuma compra", "Não reconheço essa compra", "essa compra não é minha", "número errado", "não fui eu que comprei"])("nega: %s", (text) => {
    expect(deniesPurchase(text)).toBe(true);
  });

  it.each(["oi", "10", "ainda não comprei", "não comprei ainda", "não comprei outro óculos", "comprei e não gostei", "não gostei da compra", "a lente veio com grau errado", ""])("não nega: %s", (text) => {
    expect(deniesPurchase(text)).toBe(false);
  });

  it("mesmo número com e sem 55 e 9º dígito", () => {
    expect(denialKey("556281442002")).toBe(denialKey("(62) 98144-2002"));
    expect(denialKey("5562981442002")).not.toBe(denialKey("5511981442002"));
  });

  it("respostas ao cliente sem travessões, hífens ou dados do cadastro", () => {
    expect(`${DENIAL_REPLY}${DENIAL_CPF_REPLY}`).not.toMatch(/[-–—{}]/);
  });

  it("nota da conferência por CPF", () => {
    const base = { masked: "***.424.271-**", surveyOrder: "34-13512" };
    expect(cpfCheckNote({ ...base, samePerson: true, names: ["Pedro"], orders: ["34-13512"] })).toMatch(/mesmo CPF.*1 pedido/);
    expect(cpfCheckNote({ ...base, samePerson: false, names: [], orders: [] })).toMatch(/diferente.*não tem cadastro.*cadastro errado/);
    expect(cpfCheckNote({ ...base, samePerson: false, names: ["Ana"], orders: ["2-1"] })).toMatch(/cadastro de Ana, com 1 pedido/);
  });
});
