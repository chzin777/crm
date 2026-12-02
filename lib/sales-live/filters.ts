/**
 * Filtros do /vendas/ao-vivo: seletor de lojas (busca por número ou nome da unidade, seleção múltipla) e a busca
 * global do feed (vendedor, cliente, produto/marca, número do pedido). Puro: usado pela tela e pelos testes.
 */
import type { LiveOrder } from "@/lib/sales-live/feed";

export type StoreOption = { store: string; storeLabel: string; search?: string; amount: number; orders: number };

/** Minúsculas e sem acento ("Goiânia" -> "goiania"). */
export const normalizeSearch = (value: string | null | undefined) =>
  (value ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Loja pelo número ("18", "018": código exato ou começo) ou por qualquer palavra do nome/bairro/cidade ("marista"). */
export function matchStore(option: Pick<StoreOption, "store" | "storeLabel" | "search">, term: string): boolean {
  const text = normalizeSearch(term).replace(/^(loja|lj)\s*/, "");
  if (!text) return true;
  if (/^\d+$/.test(text)) {
    const code = option.store.replace(/^0+(?=\d)/, "");
    return code.startsWith(text.replace(/^0+(?=\d)/, ""));
  }
  const haystack = normalizeSearch(`${option.storeLabel} ${option.search ?? ""}`);
  return text.split(" ").every((word) => haystack.includes(word));
}

export type StoreSort = "revenue" | "number";

/** Lojas filtradas pela busca, por faturamento (maior primeiro) ou pelo número. */
export function filterStores(options: StoreOption[], term: string, sort: StoreSort = "revenue"): StoreOption[] {
  const list = options.filter((option) => matchStore(option, term));
  return sort === "number"
    ? list.sort((a, b) => Number(a.store) - Number(b.store) || a.store.localeCompare(b.store))
    : list.sort((a, b) => b.amount - a.amount || b.orders - a.orders || Number(a.store) - Number(b.store));
}

/** As N lojas com mais faturamento no período (atalho "Top 5"). */
export const topStores = (options: StoreOption[], count = 5) =>
  filterStores(options, "", "revenue").filter((option) => option.orders > 0).slice(0, count).map((option) => option.store);

/** Texto do botão do seletor: "Todas as lojas (24)", "Loja 18 · Setor Bueno" ou "3 lojas selecionadas". */
export function storeSelectionLabel(options: Pick<StoreOption, "store" | "storeLabel">[], selected: string[]): string {
  if (!selected.length) return `Todas as lojas (${options.length})`;
  if (selected.length === 1) return options.find((option) => option.store === selected[0])?.storeLabel ?? `Loja ${selected[0]}`;
  return `${selected.length} lojas selecionadas`;
}

/** Região do IBGE de cada UF. */
const REGION_OF_UF: Record<string, string> = {
  AC: "Norte", AM: "Norte", AP: "Norte", PA: "Norte", RO: "Norte", RR: "Norte", TO: "Norte",
  AL: "Nordeste", BA: "Nordeste", CE: "Nordeste", MA: "Nordeste", PB: "Nordeste", PE: "Nordeste", PI: "Nordeste", RN: "Nordeste", SE: "Nordeste",
  DF: "Centro-Oeste", GO: "Centro-Oeste", MS: "Centro-Oeste", MT: "Centro-Oeste",
  ES: "Sudeste", MG: "Sudeste", RJ: "Sudeste", SP: "Sudeste",
  PR: "Sul", RS: "Sul", SC: "Sul",
};
export const regionOf = (state: string | null | undefined) => REGION_OF_UF[(state ?? "").trim().toUpperCase()] ?? null;

/** Filtro Estado/Região: "" = todos; "uf:GO" = Goiás; "reg:Norte" = lojas da região. */
export type PlaceFilter = string;
/** Loja sem UF no cadastro: só aparece com o filtro limpo. */
const NO_STORE = "__sem_loja__";

/** A loja (pela UF do cadastro) entra no filtro de Estado/Região? */
export function storeInPlace(state: string | null | undefined, place: PlaceFilter): boolean {
  if (!place) return true;
  const uf = (state ?? "").trim().toUpperCase();
  if (!uf) return false;
  if (place.startsWith("uf:")) return uf === place.slice(3);
  if (place.startsWith("reg:")) return regionOf(uf) === place.slice(4);
  return true;
}

/** Opções do seletor: regiões (quando há lojas em mais de uma) e cada UF com lojas, com a contagem. */
export function placeOptions(stores: { store: string; state?: string }[]): { value: string; label: string }[] {
  const byState = new Map<string, number>();
  for (const item of stores) if (item.state) byState.set(item.state, (byState.get(item.state) ?? 0) + 1);
  const states = [...byState.keys()].sort();
  const regions = [...new Set(states.map((uf) => regionOf(uf)).filter((region): region is string => !!region))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const count = (n: number) => `${n} ${n === 1 ? "loja" : "lojas"}`;
  return [
    ...(regions.length > 1 ? regions.map((region) => ({ value: `reg:${region}`, label: `Região ${region} (${count(stores.filter((item) => regionOf(item.state) === region).length)})` })) : []),
    ...states.map((uf) => ({ value: `uf:${uf}`, label: `${uf} (${count(byState.get(uf) ?? 0)})` })),
  ];
}

/** Rótulo curto do filtro ("GO", "Região Norte"). */
export const placeLabel = (place: PlaceFilter) => (place.startsWith("uf:") ? place.slice(3) : place.startsWith("reg:") ? `Região ${place.slice(4)}` : "");

/**
 * Lojas que valem no recorte: as escolhidas no seletor dentro do Estado/Região, ou todas as do Estado/Região.
 * Estado sem nenhuma loja no período devolve um código impossível (zero pedidos), nunca "todas".
 */
export function scopeStores(selected: string[], place: PlaceFilter, stores: { store: string; state?: string }[]): string[] {
  if (!place) return selected;
  const inPlace = new Set(stores.filter((item) => storeInPlace(item.state, place)).map((item) => item.store));
  const scoped = selected.length ? selected.filter((code) => inPlace.has(code)) : [...inPlace];
  return scoped.length ? scoped : [NO_STORE];
}

/** Pedidos das lojas escolhidas (nenhuma escolhida = todas). */
export function ordersInStores(orders: LiveOrder[], selected: string[]): LiveOrder[] {
  if (!selected.length) return orders;
  const keys = new Set(selected);
  return orders.filter((order) => keys.has(order.store));
}

/**
 * Busca global do feed: todas as palavras precisam aparecer em vendedor, cliente, produtos/marcas (resumo e itens),
 * número do pedido, loja ou pagamento. Número sozinho também acha o pedido pelo começo ("5154" -> 51547).
 */
export function matchOrder(order: LiveOrder, query: string): boolean {
  const text = normalizeSearch(query);
  if (!text) return true;
  if (/^\d+$/.test(text) && order.order.replace(/^0+(?=\d)/, "").startsWith(text.replace(/^0+(?=\d)/, ""))) return true;
  const haystack = normalizeSearch([
    order.seller, order.customer, order.summary, order.order, order.storeLabel, order.payment,
    ...(order.lines ?? []).flatMap((line) => [line.label, line.description]),
  ].filter(Boolean).join(" "));
  return text.split(" ").every((word) => haystack.includes(word));
}

export const searchOrders = (orders: LiveOrder[], query: string) => (normalizeSearch(query) ? orders.filter((order) => matchOrder(order, query)) : orders);
