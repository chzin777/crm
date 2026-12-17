/**
 * Preço do produto em outras lojas da internet (modal de Avisos de produtos da loja online): pede a pesquisa à IA e só
 * aceita o que dá para conferir. Sem banco nem rede própria: cache e fetch entram por parâmetro para os testes.
 */

import { parseErpName } from "@/lib/ai/product-names";

export const MARKET_TTL_MS = 24 * 60 * 60 * 1000;
export const MARKET_TIMEOUT_MS = 35_000;
const MAX_OFFERS = 10;

/** igual = mesmo modelo (qualquer cor); falso = parecido da mesma marca. */
export type MarketOffer = { loja: string; titulo: string; preco: number; url: string; igual: boolean };
export type MarketResult = { offers: MarketOffer[]; checkedAt: string };
export type MarketProduct = { name: string; description: string; brand: string | null };

const compact = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Código do modelo: "0RB4165L" → RB + 4165; "0PR A53V" → A53V. null = cadastro sem código confiável. */
export function modelCode(product: MarketProduct): { label: string; prefix: string; core: string } | null {
  const reference = parseErpName(product.description, product.brand).referencia;
  if (!reference) return null;
  const tokens = reference.split(" ").map((token) => token.replace(/^0(?=[A-Za-z])/, ""));
  const token = tokens.map(compact).reverse().find((item) => /\d/.test(item) && item.length >= 3);
  if (!token) return null;
  const digits = token.match(/^([A-Z]*)(\d{3,})/);
  return { label: tokens.join(" "), prefix: digits?.[1] ?? "", core: digits?.[2] ?? token };
}

export function marketPrompt(product: MarketProduct) {
  const parsed = parseErpName(product.description, product.brand);
  const code = modelCode(product);
  return [
    "Pesquise em lojas online do Brasil por quanto este produto de ótica, novo e original, está à venda hoje.",
    'Responda SOMENTE com JSON: {"ofertas":[{"loja":"nome da loja","titulo":"nome do anúncio","preco":199.9,"url":"página onde o preço aparece","igual":true}]}',
    `Traga até ${MAX_OFFERS} ofertas de lojas diferentes, primeiro as do mesmo modelo (igual=true, qualquer cor). Se houver menos de 3, complete com modelos parecidos da mesma marca e do mesmo tipo (igual=false).`,
    "preco: valor em reais mostrado na página, à vista e sem lente de grau. Se a página não mostrar o preço, não inclua a oferta. Nunca estime.",
    "Ignore oticasbrasil.com.br, usados, réplicas, peças avulsas (lentes, hastes) e lojas de fora do Brasil. Se não achar nada, devolva ofertas vazia.",
    `Produto: ${product.name}`,
    `Tipo: ${parsed.tipo ?? "Óculos"}. Marca: ${parsed.marca ?? product.brand ?? "não informada"}.${code ? ` Código do modelo: ${code.label}.` : ""}`,
  ].join("\n");
}

const OWN_STORE = /(^|\.)oticasbrasil\.com\.br$/;
const hostOf = (url: string) => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && !parsed.username ? parsed.hostname.toLowerCase().replace(/^www\./, "") : null;
  } catch {
    return null;
  }
};
const clean = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Mesmo modelo só com o código no anúncio e sem outro código da mesma família no endereço (CRM42364 x crm42544). */
function sameModel(offer: { titulo: string; url: string }, code: ReturnType<typeof modelCode>) {
  if (!code || !compact(offer.titulo).includes(code.core)) return false;
  if (code.prefix.length < 2) return true;
  const inUrl = [...offer.url.toUpperCase().matchAll(new RegExp(`(?<![A-Z])${code.prefix}[-_ ]?(\\d{3,})`, "g"))].map((match) => match[1]);
  return !inUrl.length || inUrl.includes(code.core);
}

/** Uma oferta por loja (a do mesmo modelo, depois a mais barata), iguais primeiro. */
export function bestPerStore(offers: MarketOffer[]) {
  const byStore = new Map<string, MarketOffer>();
  for (const offer of offers) {
    const host = hostOf(offer.url) ?? offer.url;
    const known = byStore.get(host);
    if (!known || (offer.igual && !known.igual) || (offer.igual === known.igual && offer.preco < known.preco)) byStore.set(host, offer);
  }
  return [...byStore.values()].sort((a, b) => Number(b.igual) - Number(a.igual) || a.preco - b.preco).slice(0, MAX_OFFERS);
}

/** Lê a resposta: preço válido, site que a busca realmente visitou, uma oferta por loja. null = resposta ilegível. */
export function parseOffers(raw: string, sources: string[], product: MarketProduct): MarketOffer[] | null {
  let list: unknown;
  try {
    list = (JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] ?? "") as { ofertas?: unknown }).ofertas;
  } catch {
    return null;
  }
  if (!Array.isArray(list)) return null;
  const visited = new Set(sources.map(hostOf).filter(Boolean));
  const code = modelCode(product);
  const offers: MarketOffer[] = [];
  for (const item of list as Record<string, unknown>[]) {
    const url = clean(item?.url, 600);
    const host = hostOf(url);
    const preco = typeof item?.preco === "number" ? Math.round(item.preco * 100) / 100 : 0;
    const titulo = clean(item?.titulo, 140);
    if (!host || OWN_STORE.test(host) || !visited.has(host) || !titulo || !(preco >= 20 && preco <= 100_000)) continue;
    offers.push({ loja: clean(item.loja, 60) || host, titulo, preco, url, igual: item.igual === true && sameModel({ titulo, url }, code) });
  }
  return bestPerStore(offers);
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
type SearchDeps = { apiKey: string; model: string; fetch?: FetchLike; onUsage?: (usage: { input: number; output: number; cached?: number; ok: boolean }) => unknown };

/** Pesquisa pela ferramenta web_search da OpenAI. null = falhou (não vai para o cache). */
export async function searchMarket(product: MarketProduct, deps: SearchDeps): Promise<MarketOffer[] | null> {
  const call = deps.fetch ?? (fetch as unknown as FetchLike);
  try {
    const response = await call("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${deps.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: deps.model,
        tools: [{ type: "web_search", user_location: { type: "approximate", country: "BR" } }],
        include: ["web_search_call.action.sources"],
        max_output_tokens: 3000,
        input: marketPrompt(product),
      }),
      signal: AbortSignal.timeout(MARKET_TIMEOUT_MS),
    });
    const body = (await response.json()) as { output?: { content?: { text?: string; annotations?: { url?: string }[] }[]; action?: { url?: string; sources?: { url?: string }[] } }[]; usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number } } };
    await deps.onUsage?.({ input: body.usage?.input_tokens ?? 0, output: body.usage?.output_tokens ?? 0, cached: body.usage?.input_tokens_details?.cached_tokens ?? 0, ok: response.ok });
    if (!response.ok) return null;
    const output = body.output ?? [];
    const parts = output.flatMap((item) => item.content ?? []);
    const sources = [
      ...output.flatMap((item) => [item.action?.url, ...(item.action?.sources ?? []).map((source) => source.url)]),
      ...parts.flatMap((part) => (part.annotations ?? []).map((note) => note.url)),
    ].filter((url): url is string => !!url);
    return parseOffers(parts.map((part) => part.text ?? "").join(""), sources, product);
  } catch {
    await deps.onUsage?.({ input: 0, output: 0, ok: false });
    return null;
  }
}

/** Anúncio a menos de 40% do preço típico costuma ser réplica (R$ 104 num Ray-Ban de R$ 850): fica de fora. */
export function withoutFakes(offers: MarketOffer[]) {
  if (offers.length < 3) return offers;
  const typical = offers.map((offer) => offer.preco).sort((a, b) => a - b)[Math.floor(offers.length / 2)];
  return offers.filter((offer) => offer.preco >= typical * 0.4);
}

/** Cada pesquisa visita lojas diferentes e a média oscila: junta três. null só quando todas falham. */
export async function searchMarketWide(product: MarketProduct, deps: SearchDeps, rounds = 3): Promise<MarketOffer[] | null> {
  const results = (await Promise.all(Array.from({ length: rounds }, () => searchMarket(product, deps)))).filter((offers) => offers !== null);
  return results.length ? bestPerStore(withoutFakes(results.flat())) : null;
}

type CacheRow = { details: string | null; updatedAt: Date };
export type MarketCache = { get: (key: string) => Promise<CacheRow | null>; set: (row: { key: string; query: string; details: string }) => Promise<unknown> };

/** Uma pesquisa por produto por dia, e só uma por vez quando duas pessoas abrem o mesmo aviso. */
export function createMarketService(deps: { cache: MarketCache; search: (product: MarketProduct) => Promise<MarketOffer[] | null>; now?: () => number }) {
  const now = deps.now ?? Date.now;
  const running = new Map<string, Promise<MarketResult | null>>();
  const load = async (key: string, product: MarketProduct): Promise<MarketResult | null> => {
    const row = await deps.cache.get(key).catch(() => null);
    if (row?.details && now() - row.updatedAt.getTime() < MARKET_TTL_MS) {
      try {
        return { offers: JSON.parse(row.details) as MarketOffer[], checkedAt: row.updatedAt.toISOString() };
      } catch {
        // Registro ilegível: pesquisa de novo.
      }
    }
    const offers = await deps.search(product);
    if (!offers) return null;
    await deps.cache.set({ key, query: product.name, details: JSON.stringify(offers) }).catch(() => undefined);
    return { offers, checkedAt: new Date(now()).toISOString() };
  };
  return (key: string, product: MarketProduct) => {
    const current = running.get(key) ?? load(key, product).finally(() => running.delete(key));
    running.set(key, current);
    return current;
  };
}
