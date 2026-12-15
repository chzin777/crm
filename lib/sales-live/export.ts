/**
 * Relatório em planilha do /vendas/ao-vivo (puro): quantidade vendida por loja, vendedor e produto, com os filtros
 * escolhidos no modal. Conta unidades vendidas; devolução não entra (o VMSet não informa o vendedor dela).
 */
import { ordersInStores, scopeStores, type PlaceFilter } from "@/lib/sales-live/filters";
import { filterOrdersByItems, type FilterOption, type ItemFilter } from "@/lib/sales-live/item-filter";
import type { LiveOrder } from "@/lib/sales-live/feed";

export const NO_SELLER = "Não informado";
const sellerName = (order: Pick<LiveOrder, "seller">) => order.seller ?? NO_SELLER;

export type ReportFilter = { stores: string[]; place: PlaceFilter; sellers: string[]; items: ItemFilter };
export type ReportRow = { store: string; seller: string; product: string; quantity: number };

/** Na loja online a descrição do item traz só cor/tamanho: o nome do produto passa a vir junto. */
export const withOnlineProductNames = (orders: LiveOrder[]): LiveOrder[] =>
  orders.map((order) => ({ ...order, lines: order.lines?.map((line) => ({ ...line, description: [line.label, line.description].filter(Boolean).join(" · ") })) }));

export const ordersOfSellers = (orders: LiveOrder[], sellers: string[]) => (sellers.length ? orders.filter((order) => sellers.includes(sellerName(order))) : orders);

/** Vendedores dos pedidos, com unidades e R$ de cada um (maior faturamento primeiro). */
export function sellerOptions(orders: LiveOrder[]): FilterOption[] {
  const byName = new Map<string, FilterOption>();
  for (const order of orders) {
    const value = sellerName(order);
    const entry = byName.get(value) ?? { value, units: 0, amount: 0 };
    entry.units += order.items;
    entry.amount = Math.round((entry.amount + order.amount) * 100) / 100;
    byName.set(value, entry);
  }
  return [...byName.values()].sort((a, b) => b.amount - a.amount || collator.compare(a.value, b.value));
}

/** Uma linha por loja + vendedor + produto, com as unidades somadas (sem ordenar: roda a cada filtro mexido no modal). */
export function salesReportRows(orders: LiveOrder[], stores: { store: string; state?: string }[], filter: ReportFilter): ReportRow[] {
  const scoped = ordersInStores(orders, scopeStores(filter.stores, filter.place, stores));
  const rows = new Map<string, ReportRow>();
  for (const order of filterOrdersByItems(ordersOfSellers(scoped, filter.sellers), filter.items)) {
    for (const line of order.lines ?? []) {
      const product = line.description ?? line.label;
      const key = JSON.stringify([order.store, sellerName(order), product]);
      const row = rows.get(key) ?? { store: order.storeLabel, seller: sellerName(order), product, quantity: 0 };
      row.quantity += line.quantity;
      rows.set(key, row);
    }
  }
  return [...rows.values()];
}

// Um comparador só: localeCompare com idioma recria as regras a cada comparação e passa de 1 s com milhares de linhas.
const collator = new Intl.Collator("pt-BR", { numeric: true });

/** Ordem da planilha: loja, vendedor, mais vendidos primeiro. */
export const sortReportRows = (rows: ReportRow[]) =>
  [...rows].sort((a, b) => collator.compare(a.store, b.store) || collator.compare(a.seller, b.seller) || b.quantity - a.quantity || collator.compare(a.product, b.product));

/** Arquivo .xlsx do relatório (a biblioteca só é carregada na hora de exportar). */
export async function salesReportFile(rows: ReportRow[]): Promise<ArrayBuffer> {
  const XLSX = await import("xlsx");
  const sheet = XLSX.utils.aoa_to_sheet([["Loja", "Vendedor", "Produto", "Quantidade"], ...sortReportRows(rows).map((row) => [row.store, row.seller, row.product, row.quantity])]);
  sheet["!cols"] = [{ wch: 34 }, { wch: 26 }, { wch: 54 }, { wch: 12 }];
  sheet["!autofilter"] = { ref: `A1:D${rows.length + 1}` };
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Vendas");
  return XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}
