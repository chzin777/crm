import { describe, expect, it } from "vitest";
import { DEFAULT_REGIONAL_ROUTING, cepInText, dddOf, decideRegion, keepsRegionalQueue, mentions, mergeRegionalRouting, regionalTarget } from "@/lib/chat/regional-routing";

const settings = { ...DEFAULT_REGIONAL_ROUTING, adIds: ["120210000001"] };

describe("regional routing (Tocantins)", () => {
  it("recurring customer wins over every other signal", () => {
    expect(decideRegion({ lastPurchaseStoreState: "TO", lastPurchaseStoreName: "LJ 301", phone: "5562999990000" }, settings)).toMatchObject({ region: "TO", source: "recorrente" });
    // Comprou em Goiás: DDD 63 e cadastro não mudam a região.
    expect(decideRegion({ lastPurchaseStoreState: "GO", contactState: "TO", phone: "5563999990000" }, settings)).toMatchObject({ region: "other", source: "recorrente" });
    expect(decideRegion({ contactStoreState: "TO" }, settings)).toMatchObject({ region: "TO", source: "recorrente" });
  });

  it("ad leads by ad id, ad text or the ad's prefilled message", () => {
    expect(decideRegion({ referral: { source_id: "120210000001" }, phone: "5511999990000" }, settings)).toMatchObject({ region: "TO", source: "anuncio" });
    expect(decideRegion({ referral: { source_id: "999", headline: "Óculos em Araguaína com 30% off" } }, settings)).toMatchObject({ region: "TO", source: "anuncio" });
    expect(decideRegion({ firstMessage: "Olá! Vi o anúncio da loja de Palmas" }, settings)).toMatchObject({ region: "TO", source: "anuncio" });
    // Mensagem comum citando uma cidade não é anúncio.
    expect(decideRegion({ firstMessage: "Quero um óculos para ir a Palmas" }, settings).source).not.toBe("anuncio");
  });

  it("registration: UF, city and CEP; other UF stops the cascade before the DDD", () => {
    expect(decideRegion({ contactState: "to" }, settings)).toMatchObject({ region: "TO", source: "cadastro" });
    expect(decideRegion({ contactCity: "ARAGUAINA" }, settings)).toMatchObject({ region: "TO", source: "cadastro" });
    expect(decideRegion({ contactCep: "77015-000" }, settings)).toMatchObject({ region: "TO", source: "cadastro" });
    expect(decideRegion({ contactState: "GO", phone: "5563999990000" }, settings)).toMatchObject({ region: "other", source: "cadastro" });
  });

  it("DDD 63 is the last tie-breaker and other DDDs stay unknown", () => {
    expect(decideRegion({ phone: "5563981234567" }, settings)).toMatchObject({ region: "TO", source: "ddd" });
    expect(decideRegion({ phone: "63981234567" }, settings)).toMatchObject({ region: "TO", source: "ddd" });
    expect(decideRegion({ phone: "5562981234567" }, settings)).toMatchObject({ region: null, source: null });
  });

  it("triage answers (city or CEP) count only when given", () => {
    expect(decideRegion({ triageText: "sou de porto nacional" }, settings)).toMatchObject({ region: "TO", source: "triagem" });
    expect(decideRegion({ triageText: "meu cep é 77818-530" }, settings)).toMatchObject({ region: "TO", source: "triagem" });
    expect(decideRegion({ triageText: "moro em Goiânia" }, settings).region).toBeNull();
  });

  it("helpers", () => {
    expect(dddOf("5563999990000")).toBe("63");
    expect(dddOf("123")).toBeNull();
    expect(cepInText("cep 77015000")).toBe("77015000");
    expect(mentions("palmasmart", ["Palmas"])).toBeNull();
    expect(mentions("Sou de ARAGUAÍNA!", ["Araguaína"])).toBe("Araguaína");
  });

  it("falls back to the normal queue without linked or online attendants", () => {
    const base = { settings, queueActive: true, fallbackQueueId: "geral" };
    expect(regionalTarget({ ...base, members: 0, online: 0 })).toMatchObject({ queueId: "geral", routed: false });
    expect(regionalTarget({ ...base, members: 2, online: 0 })).toMatchObject({ queueId: "geral", routed: false });
    expect(regionalTarget({ ...base, settings: { ...settings, fallbackWhenOffline: false }, members: 2, online: 0 })).toMatchObject({ queueId: settings.queueId, routed: true });
    expect(regionalTarget({ ...base, members: 2, online: 1 })).toMatchObject({ queueId: settings.queueId, routed: true });
    expect(regionalTarget({ ...base, queueActive: false, members: 2, online: 1 })).toMatchObject({ routed: false });
  });

  it("handoff keeps specific subjects and named people", () => {
    expect(keepsRegionalQueue({ name: "Vendas", source: "ai" })).toBe(true);
    expect(keepsRegionalQueue({ name: "Atendimento Geral", source: "fallback" })).toBe(true);
    expect(keepsRegionalQueue({ name: "Financeiro", source: "ai" })).toBe(false);
    expect(keepsRegionalQueue({ name: "Pós-venda", source: "fixed" })).toBe(false);
    expect(keepsRegionalQueue({ name: "Vendas", source: "staff" })).toBe(false);
  });

  it("merges stored settings with safe defaults", () => {
    const merged = mergeRegionalRouting({ enabled: false, ddds: ["(63)", "x"], cepFrom: "77000-000", cepTo: "abc" });
    expect(merged.enabled).toBe(false);
    expect(merged.botTriage).toBe(false);
    expect(merged.ddds).toEqual(["63"]);
    expect(merged.cepFrom).toBe("77000000");
    expect(merged.cepTo).toBe("77999999");
    expect(merged.adKeywords).toContain("Palmas");
  });
});
