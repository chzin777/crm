import type { StoreRef } from "@/lib/inteligencia/types";

/** Categorias da VIEW_OTCS_ESTOQUE do VMSet (lente de laboratório e serviço ficam fora). */
export const BRAND_STOCK_CATEGORIES = ["ARMACAO", "OCULOS SOLAR", "LENTES DE CONTATO", "ACESSORIOS"];

/** Saldo disponível de uma marca numa loja e categoria; valor a preço de venda. */
export type BrandStockCell = { brand: string; store: number; category: string; qty: number; value: number };
export type BrandStockReport = { stockAt: string | null; stores: StoreRef[]; cells: BrandStockCell[] };
export type BrandStockFilter = { categories: string[]; region?: string; store?: number | null; brand?: string | null };
/** Linha somada por marca ou por loja; `spread` = em quantas lojas a marca está, ou quantas marcas a loja tem. */
export type BrandStockRow = { key: string; qty: number; value: number; spread: number };
export type BrandStockProduct = { code: string; description: string; brand: string; category: string; price: number; qty: number; stores: number };

export function filterCells(report: BrandStockReport, filter: BrandStockFilter): BrandStockCell[] {
  const regions = new Map(report.stores.map((s) => [s.code, s.region as string]));
  return report.cells.filter(
    (c) =>
      filter.categories.includes(c.category) &&
      (!filter.region || regions.get(c.store) === filter.region) &&
      (!filter.store || c.store === filter.store) &&
      (!filter.brand || c.brand === filter.brand),
  );
}

export function groupCells(cells: BrandStockCell[], by: "brand" | "store"): BrandStockRow[] {
  const groups = new Map<string, { qty: number; value: number; others: Set<string | number> }>();
  for (const c of cells) {
    const key = String(c[by]);
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { qty: 0, value: 0, others: new Set() }));
    g.qty += c.qty;
    g.value += c.value;
    g.others.add(by === "brand" ? c.store : c.brand);
  }
  return [...groups]
    .map(([key, g]) => ({ key, qty: g.qty, value: g.value, spread: g.others.size }))
    .sort((a, b) => b.qty - a.qty || a.key.localeCompare(b.key, "pt-BR"));
}
