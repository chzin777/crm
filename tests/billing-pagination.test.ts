import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, groupCustomers, paginate, parseFilters, parsePagination, type Receivable } from "@/lib/billing/rules";

const TODAY = "2026-11-30";
const receivable = (index: number, storeCode: string): Receivable => ({
  id: `t${index}`, cpf: String(10_000_000_000 + index), name: `CLIENTE ${String(index).padStart(3, "0")}`, mobile: "(62) 99812-3344", phone: "",
  number: String(1000 + index), installment: "1", due: "2026-11-10", amount: 100 + index, paid: null, store: `LOJA ${storeCode}`, storeCode,
  invoice: "", issuedAt: "2026-10-01", position: "ABERTO",
});
// 340 clientes: 240 na loja 7 e 100 na loja 12.
const base = Array.from({ length: 340 }, (_, index) => receivable(index, index < 240 ? "7" : "12"));
const filtersOf = (extra: Record<string, unknown> = {}) => {
  const parsed = parseFilters({ dueFrom: "2026-01-01", dueTo: "2026-11-29", ...extra });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.filters;
};

describe("paginação dos inadimplentes", () => {
  it("page/pageSize: padrão 25, teto 100, lixo vira padrão; aceita limit", () => {
    expect(parsePagination({})).toEqual({ page: 1, pageSize: DEFAULT_PAGE_SIZE });
    expect(parsePagination({ page: "3", pageSize: "50" })).toEqual({ page: 3, pageSize: 50 });
    expect(parsePagination({ page: 0, pageSize: 5000 })).toEqual({ page: 1, pageSize: MAX_PAGE_SIZE });
    expect(parsePagination({ page: "abc", limit: "100" })).toEqual({ page: 1, pageSize: 100 });
    expect(parsePagination({ page: -2, pageSize: -1 })).toEqual({ page: 1, pageSize: DEFAULT_PAGE_SIZE });
  });

  it("totalCount, totalPages e fatia certa (340 registros → 14 páginas de 25)", () => {
    const groups = groupCustomers(base, filtersOf(), TODAY, () => undefined);
    const first = paginate(groups, { page: 1, pageSize: 25 });
    expect(first).toMatchObject({ page: 1, pageSize: 25, totalCount: 340, totalPages: 14 });
    expect(first.items).toHaveLength(25);
    const last = paginate(groups, { page: 14, pageSize: 25 });
    expect(last.items).toHaveLength(340 - 13 * 25);
    // Sem sobreposição nem buraco entre páginas.
    const all = Array.from({ length: 14 }, (_, index) => paginate(groups, { page: index + 1, pageSize: 25 }).items.map((item) => item.cpf)).flat();
    expect(new Set(all).size).toBe(340);
    // Página além do fim cai na última; lista vazia tem 1 página.
    expect(paginate(groups, { page: 99, pageSize: 100 })).toMatchObject({ page: 4, totalPages: 4 });
    expect(paginate([], { page: 3, pageSize: 25 })).toMatchObject({ items: [], page: 1, totalCount: 0, totalPages: 1 });
  });

  it("paginação vem DEPOIS dos filtros (loja, valor) e o total é da base filtrada", () => {
    const store12 = groupCustomers(base, filtersOf({ stores: ["12"] }), TODAY, () => undefined);
    expect(paginate(store12, { page: 1, pageSize: 50 })).toMatchObject({ totalCount: 100, totalPages: 2 });
    expect(paginate(store12, { page: 2, pageSize: 50 }).items.every((group) => group.storeCode === "12")).toBe(true);
    const pricey = groupCustomers(base, filtersOf({ minAmount: 400 }), TODAY, () => undefined);
    expect(paginate(pricey, { page: 1, pageSize: 25 })).toMatchObject({ totalCount: 40, totalPages: 2 });
  });

  it("API devolve page/pageSize/totalCount/totalPages e totais da base filtrada inteira; tela usa o paginador", () => {
    const route = readFileSync("app/api/financeiro/clientes/route.ts", "utf8");
    expect(route).toContain("page: page.page, pageSize: page.pageSize, totalCount: page.totalCount, totalPages: page.totalPages");
    expect(route.indexOf("const totals")).toBeLessThan(route.indexOf("const page = paginate"));
    const screen = readFileSync("app/financeiro/inadimplentes/page.tsx", "utf8");
    expect(screen).toContain("pageSizes={[...PAGE_SIZES]}");
    expect(screen).toContain('scrollIntoView({ behavior: "smooth", block: "start" })');
    expect(screen).toContain("setPage(1)");
  });
});
