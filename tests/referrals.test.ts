import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  benefitText, campaignIsLive, eligibleAmount, extractReferralCode, isSelfReferral, itemInScope, notifyParams, phoneKey, prefilledMessage, stepIndex, templateVariableCount,
} from "@/lib/referrals/shared";
import { resolveAccess } from "@/lib/permissions";

describe("código [REF:...] na mensagem do lead", () => {
  it("extrai o código em maiúsculas, com variações de escrita", () => {
    expect(extractReferralCode("Olá! Vim pela indicação da Ana [REF:ab12cd34]")).toBe("AB12CD34");
    expect(extractReferralCode("[ ref - XYZ987 ] quero saber")).toBe("XYZ987");
    expect(extractReferralCode("sem código aqui")).toBeNull();
    expect(extractReferralCode("[REF:abc]")).toBeNull();
  });

  it("mensagem pré-preenchida leva o código e o nome de quem indicou", () => {
    expect(prefilledMessage("", "AB12CD34", "Ana")).toBe("Olá! Vim pela indicação de Ana e quero saber do meu presente. [REF:AB12CD34]");
    expect(prefilledMessage("Oi, a {indicador} me indicou", "AB12CD34", "Ana")).toBe("Oi, a Ana me indicou [REF:AB12CD34]");
    expect(extractReferralCode(prefilledMessage("", "QWERTY23", ""))).toBe("QWERTY23");
  });
});

describe("escopo da regra por produto", () => {
  const rule = { scopeType: "produtos", scopeCategories: ["Óculos Solar"], scopeBrands: ["ray-ban"], scopeProductCodes: ["RB4165"] };
  it("casa categoria (sem acento/maiúsculas), marca ou código", () => {
    expect(itemInScope(rule, { productCode: "X", category: "OCULOS SOLAR", brand: "", amount: 1 })).toBe(true);
    expect(itemInScope(rule, { productCode: "X", category: "ARMACAO", brand: "RAY-BAN", amount: 1 })).toBe(true);
    expect(itemInScope(rule, { productCode: "rb4165", category: "", brand: "", amount: 1 })).toBe(true);
    expect(itemInScope(rule, { productCode: "Y", category: "LENTE", brand: "ZEISS", amount: 1 })).toBe(false);
  });
  it("valor mínimo conta só os itens no escopo; regra geral conta tudo", () => {
    const items = [{ productCode: "RB4165", category: "OCULOS SOLAR", brand: "RAY-BAN", amount: 600 }, { productCode: "L1", category: "LENTE", brand: "ZEISS", amount: 900 }];
    expect(eligibleAmount(rule, items)).toBe(600);
    expect(eligibleAmount({ scopeType: "geral", scopeCategories: [], scopeBrands: [], scopeProductCodes: [] }, items)).toBe(1500);
  });
});

describe("antifraude", () => {
  it("telefone com/sem 55 e com/sem 9º dígito é o mesmo número", () => {
    expect(phoneKey("5562984341780")).toBe(phoneKey("(62) 8434-1780"));
    expect(phoneKey("62984341780")).toBe("6284341780");
  });
  it("bloqueia autoindicação por telefone ou CPF", () => {
    expect(isSelfReferral({ phone: "5562984341780" }, { phone: "556284341780" })).toBe(true);
    expect(isSelfReferral({ cpf: "123.456.789-09" }, { cpf: "12345678909", phone: "5511999990000" })).toBe(true);
    expect(isSelfReferral({ phone: "5562984341780", cpf: "12345678909" }, { phone: "5562999990000", cpf: "98765432100" })).toBe(false);
  });
  it("campanha só vale ativa e dentro da vigência", () => {
    expect(campaignIsLive({ isActive: true, startsAt: "2026-12-01", endsAt: "2026-12-31" }, "2026-12-02")).toBe(true);
    expect(campaignIsLive({ isActive: true, startsAt: "2026-12-05", endsAt: null }, "2026-12-02")).toBe(false);
    expect(campaignIsLive({ isActive: true, startsAt: null, endsAt: "2026-11-30" }, "2026-12-02")).toBe(false);
    expect(campaignIsLive({ isActive: false, startsAt: null, endsAt: null }, "2026-12-02")).toBe(false);
  });
});

describe("prêmios e aviso", () => {
  it("texto do prêmio por tipo", () => {
    expect(benefitText("PERCENTUAL_DESCONTO", 10, "")).toBe("10% de desconto");
    expect(benefitText("CREDITO_LOJA", 50, "")).toMatch(/R\$\s?50,00 de crédito na loja/);
    expect(benefitText("BRINDE_OCULOS", null, "Óculos de sol básico")).toBe("Óculos de sol básico");
  });
  it("variáveis do modelo na ordem, cortadas ao que o modelo usa", () => {
    expect(templateVariableCount("Oi {{1}}, {{2}} comprou! Seu prêmio: {{3}}. Código {{4}} ({{1}})")).toBe(4);
    expect(notifyParams({ referrerName: "Ana Maria", referredName: "João Silva", prize: "10% de desconto", code: "PRM-ABC123" })).toEqual(["Ana", "João", "10% de desconto", "PRM-ABC123"]);
  });
  it("etapas do funil em ordem", () => {
    expect(stepIndex("CLICADO")).toBe(0);
    expect(stepIndex("PREMIO_RESGATADO")).toBe(5);
    expect(stepIndex("CANCELADO")).toBe(-1);
  });
});

describe("integração", () => {
  it("rota pública registra o clique sem travar e o webhook procura o código", () => {
    expect(readFileSync("middleware.ts", "utf8")).toContain('"/i/"');
    expect(readFileSync("app/i/[code]/route.ts", "utf8")).toMatch(/registerClick\([\s\S]*\.catch\(/);
    expect(readFileSync("app/api/whatsapp/webhook/route.ts", "utf8")).toContain("attachReferralFromMessage(recorded.conversationId, recorded.text)");
    expect(readFileSync("lib/chat/clock.ts", "utf8")).toContain("scheduleReferralSync(now)");
  });
  it("permissão nova herda de quem já cuidava de campanhas", () => {
    expect(resolveAccess("user", { campanhas: true }).indicacoes).toBe(true);
    expect(resolveAccess("user", { chat: true }).indicacoes).toBe(false);
  });
});
