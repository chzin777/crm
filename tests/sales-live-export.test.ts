import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildOrders, type SaleItem } from "@/lib/sales-live/feed";
import { EMPTY_ITEM_FILTER } from "@/lib/sales-live/item-filter";
import { NO_SELLER, salesReportFile, salesReportRows, sellerOptions, sortReportRows, withOnlineProductNames, type ReportFilter } from "@/lib/sales-live/export";

const DAY = "2026-12-10";
const sale = (id: string, store: string, order: string, seller: string | null, brand: string, description: string | null, quantity: number): SaleItem => ({
  id, store, order, seller, brand, description, quantity, time: "10:00:00", category: "OCULOS DE SOL", amount: 100 * quantity, date: DAY, orderDate: DAY,
});
const orders = buildOrders([
  sale("1", "4", "100", "ANA SILVA", "RAY BAN", "RB3025", 1),
  sale("2", "4", "101", "ANA SILVA", "RAY BAN", "RB3025", 2),
  sale("3", "4", "101", "ANA SILVA", "OAKLEY", "HOLBROOK", 1),
  sale("4", "10", "200", "BIA SOUZA", "RAY BAN", "RB3025", 1),
  sale("5", "10", "201", null, "OAKLEY", null, 1),
], DAY, { storeLabel: (store) => `Loja ${store}` });
const stores = [{ store: "4", state: "GO" }, { store: "10", state: "PA" }];
const rows = (patch: Partial<ReportFilter> = {}) => sortReportRows(salesReportRows(orders, stores, { stores: [], place: "", sellers: [], items: EMPTY_ITEM_FILTER, ...patch }));

describe("relatório .xlsx do /vendas/ao-vivo", () => {
  it("soma as unidades por loja, vendedor e produto", () => {
    expect(rows()).toEqual([
      { store: "Loja 4", seller: "Ana Silva", product: "Rb3025", quantity: 3 },
      { store: "Loja 4", seller: "Ana Silva", product: "Holbrook", quantity: 1 },
      { store: "Loja 10", seller: "Bia Souza", product: "Rb3025", quantity: 1 },
      { store: "Loja 10", seller: NO_SELLER, product: "Oakley", quantity: 1 },
    ]);
  });

  it("aplica loja, estado, vendedor e itens", () => {
    expect(rows({ stores: ["10"] })).toHaveLength(2);
    expect(rows({ place: "uf:GO" }).every((row) => row.store === "Loja 4")).toBe(true);
    expect(rows({ stores: ["4"], place: "uf:PA" })).toEqual([]);
    expect(rows({ sellers: [NO_SELLER] }).map((row) => row.product)).toEqual(["Oakley"]);
    expect(rows({ items: { ...EMPTY_ITEM_FILTER, brands: ["Oakley"] } }).map((row) => row.quantity)).toEqual([1, 1]);
    expect(sellerOptions(orders)[0]).toEqual({ value: "Ana Silva", units: 4, amount: 400 });
  });

  it("loja online leva o nome do produto junto da cor/tamanho", () => {
    expect(withOnlineProductNames(orders).flatMap((order) => order.lines ?? []).map((line) => line.description)).toContain("Ray-Ban · Rb3025");
  });

  it("gera a planilha com as quatro colunas e quantidade numérica", async () => {
    const book = XLSX.read(await salesReportFile(rows()), { type: "array" });
    const sheet = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets.Vendas, { header: 1 });
    expect(sheet[0]).toEqual(["Loja", "Vendedor", "Produto", "Quantidade"]);
    expect(sheet[1]).toEqual(["Loja 4", "Ana Silva", "Rb3025", 3]);
    expect(sheet).toHaveLength(5);
  });
});
