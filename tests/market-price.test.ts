import { describe, expect, it, vi } from "vitest";
import { createMarketService, MARKET_TTL_MS, marketPrompt, modelCode, parseOffers, searchMarket, searchMarketWide, withoutFakes, type MarketProduct } from "@/lib/ai/market-price";

const carmim: MarketProduct = { name: "Óculos de Sol Carmim", description: "OCS CARMIM REF CRM42364 C1", brand: "CARMIM" };
const sources = ["https://www.lojaa.com.br/x", "https://lojab.com.br/y", "https://oticasbrasil.com.br/z", "https://lojac.com.br/"];
const offer = (extra: object) => ({ loja: "Loja A", titulo: "Óculos Carmim CRM42364 C2", preco: 598, url: "https://www.lojaa.com.br/crm42364", igual: true, ...extra });
const parse = (...offers: object[]) => parseOffers(JSON.stringify({ ofertas: offers }), sources, carmim);

describe("código do modelo", () => {
  it.each([
    ["OCS RAY BAN REF 3025L 00151", "RAY BAN", "3025"],
    ["OCS RAY BAN REF-2140 1016", "RAY BAN", "2140"],
    ["OCS RAY BAN REF 0RB4165L 622/T357", "RAY BAN", "4165"],
    ["ARM PRADA REF 0PR A53V ZVN1O156", "PRADA", "A53V"],
    ["ARM RAY BAN REF-RX7133L 5826 55", "RAY BAN", "7133"],
  ])("%s", (description, brand, core) => expect(modelCode({ name: "x", description, brand })?.core).toBe(core));
  it("sem referência não inventa código", () => expect(modelCode({ name: "x", description: "OCULOS CARMIM", brand: "CARMIM" })).toBeNull());
  it("o pedido leva o código do modelo", () => expect(marketPrompt(carmim)).toContain("CRM42364"));
});

describe("ofertas aceitas", () => {
  it("descarta a própria loja, site não visitado, preço zerado e link inseguro", () => {
    expect(parse(
      offer({}),
      offer({ url: "https://oticasbrasil.com.br/p" }),
      offer({ url: "https://inventada.com.br/p" }),
      offer({ url: "https://lojab.com.br/p", preco: 0 }),
      offer({ url: "javascript:alert(1)" }),
      offer({ url: "http://lojac.com.br/p" }),
    )).toEqual([offer({})]);
  });
  it("só é igual com o código no anúncio e sem outro modelo no endereço", () => {
    expect(parse(offer({ titulo: "Óculos Carmim CRM42999" }))?.[0].igual).toBe(false);
    expect(parse(offer({ url: "https://www.lojaa.com.br/carmim-crm42544-c2" }))?.[0].igual).toBe(false);
  });
  it("uma por loja, iguais primeiro", () => {
    const result = parse(offer({ url: "https://lojab.com.br/1", igual: false, preco: 100 }), offer({ preco: 700 }), offer({ preco: 650 }));
    expect(result?.map((item) => [item.preco, item.igual])).toEqual([[650, true], [100, false]]);
  });
  it("preço de réplica fica de fora", () => {
    const prices = [104, 799, 846, 927].map((preco) => offer({ preco }));
    expect(withoutFakes(prices).map((item) => item.preco)).toEqual([799, 846, 927]);
  });
  it("resposta ilegível é falha, lista vazia não", () => {
    expect(parseOffers("não achei", sources, carmim)).toBeNull();
    expect(parse()).toEqual([]);
  });
});

describe("pesquisa e cache", () => {
  it("lê as fontes da busca e devolve null quando a API falha", async () => {
    const body = { output: [{ action: { sources: [{ url: sources[0] }] } }, { content: [{ text: JSON.stringify({ ofertas: [offer({})] }) }] }] };
    const deps = { apiKey: "k", model: "m" };
    expect(await searchMarket(carmim, { ...deps, fetch: async () => ({ ok: true, status: 200, json: async () => body }) })).toHaveLength(1);
    expect(await searchMarket(carmim, { ...deps, fetch: async () => ({ ok: false, status: 429, json: async () => ({}) }) })).toBeNull();
  });
  it("junta as pesquisas; uma que falha não derruba as outras", async () => {
    const answers = [offer({ preco: 700 }), null, offer({ url: "https://lojab.com.br/crm42364", preco: 650 })];
    let call = 0;
    const fetch = async () => {
      const item = answers[call++];
      return { ok: !!item, status: item ? 200 : 500, json: async () => ({ output: [{ action: { sources: sources.map((url) => ({ url })) } }, { content: [{ text: JSON.stringify({ ofertas: [item] }) }] }] }) };
    };
    const result = await searchMarketWide(carmim, { apiKey: "k", model: "m", fetch });
    expect(result?.map((item) => item.preco)).toEqual([650, 700]);
  });
  it("uma pesquisa por dia; falha não fica guardada", async () => {
    let row: { details: string | null; updatedAt: Date } | null = null;
    let clock = 1_000_000_000_000;
    const search = vi.fn().mockResolvedValueOnce(null).mockResolvedValue([offer({})]);
    const service = createMarketService({ now: () => clock, search, cache: { get: async () => row, set: async (next) => { row = { details: next.details, updatedAt: new Date(clock) }; } } });
    expect(await service("k", carmim)).toBeNull();
    await Promise.all([service("k", carmim), service("k", carmim)]);
    await service("k", carmim);
    expect(search).toHaveBeenCalledTimes(2);
    clock += MARKET_TTL_MS + 1;
    await service("k", carmim);
    expect(search).toHaveBeenCalledTimes(3);
  });
});
