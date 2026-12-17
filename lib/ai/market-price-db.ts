import "server-only";
import { prisma } from "@/lib/prisma";
import { recordAiUsage } from "@/lib/ai/store";
import { createMarketService, searchMarketWide, type MarketResult } from "@/lib/ai/market-price";

const MARKET_MODEL = "gpt-5.4-mini";

const serviceWith = (rounds: number) => createMarketService({
  cache: {
    get: (key) => prisma.productDetailCache.findUnique({ where: { key } }),
    set: (row) => prisma.productDetailCache.upsert({ where: { key: row.key }, create: row, update: { query: row.query, details: row.details } }),
  },
  search: async (product) => {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) return null;
    return searchMarketWide(product, {
      apiKey,
      model: MARKET_MODEL,
      onUsage: (usage) => recordAiUsage({ feature: "market-price", model: MARKET_MODEL, inputTokens: usage.input, outputTokens: usage.output, cachedTokens: usage.cached, ok: usage.ok, ...(usage.ok ? {} : { error: "Pesquisa de preço na internet falhou" }) }),
    }, rounds);
  },
});

const market = serviceWith(3);
const quickMarket = serviceWith(1);

/** Ofertas de outras lojas para um produto da loja online; o código do ERP traz a referência exata do modelo. */
export async function loadMarketPrice(input: { code: string; name: string; brand: string; quick?: boolean }): Promise<MarketResult | null> {
  const product = await prisma.catalogProduct.findUnique({ where: { code: input.code }, select: { description: true, brand: true } });
  const details = { name: input.name, description: product?.description ?? input.name, brand: product?.brand ?? (input.brand || null) };
  return input.quick ? quickMarket(`market-quick:${input.code}`, details) : market(`market-v2:${input.code}`, details);
}
