import { describe, expect, it } from "vitest";
import { denialKey, deniesPurchase, DENIAL_REPLY, surveyBlockReason } from "@/lib/purchase-denial";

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

  it("resposta ao cliente sem travessões, hífens ou pedido de CPF", () => {
    expect(`${DENIAL_REPLY}`).not.toMatch(/[-–—{}]|cpf/i);
  });

  it("pesquisa só com CPF válido e compra no VMSet", () => {
    expect(surveyBlockReason({ cpf: "52998224725", hasSale: true })).toBeNull();
    expect(surveyBlockReason({ cpf: "52998224725", hasSale: false })).toMatch(/não encontrada/);
    for (const cpf of [null, "", "11111111111", "52998224720"]) expect(surveyBlockReason({ cpf, hasSale: true })).toMatch(/sem CPF válido/);
  });
});
