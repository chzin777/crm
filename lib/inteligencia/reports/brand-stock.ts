import { BRAND_STOCK_CATEGORIES, type BrandStockProduct, type BrandStockReport } from "@/lib/inteligencia/brand-stock";
import { query } from "@/lib/inteligencia/db";
import { num, operatingStoreRefs, stockAsOf } from "@/lib/inteligencia/reports/common";
import type { Page } from "@/lib/inteligencia/types";

/**
 * Mesmo recorte da VIEW_OTCS_ESTOQUE (a view leva mais de 2 min no Oracle, por isso a tela lê o espelho): fora o que é
 * de consumo (brindes, displays e expositores), a subcategoria desativada no VMSet e o que não tem preço de venda.
 */
const SKIPPED_SUBCATEGORIES = ["BRINDES FORNECEDOR", "DISPLAY", "EXPOSITOR", "LENTES DE CONTATO"];
const SOURCE = `FROM inteligencia.estoque e
    JOIN inteligencia.produto p ON p.codigo = e.produto
    JOIN inteligencia.loja l ON l.codigo = e.loja
    LEFT JOIN public."CatalogProduct" c ON c.code = p.codigo
    WHERE p.categoria = ANY($1::text[]) AND p.preco > 0 AND upper(trim(COALESCE(c.subcategory, ''))) <> ALL($2::text[])`;

/** Estoque disponível por marca, loja e categoria, só das lojas ativas (o espelho não guarda estoque de loja encerrada). */
export async function brandStockReport(): Promise<BrandStockReport> {
  const [refs, rows, stockAt] = await Promise.all([
    operatingStoreRefs(),
    query<{ marca: string; loja: number; categoria: string; qtd: string; valor: string }>(
      `SELECT p.marca, e.loja, p.categoria, SUM(e.qtd) qtd, SUM(e.qtd * p.preco) valor
       ${SOURCE}
       GROUP BY p.marca, e.loja, p.categoria`,
      [BRAND_STOCK_CATEGORIES, SKIPPED_SUBCATEGORIES],
    ),
    stockAsOf(),
  ]);
  return {
    stockAt,
    stores: [...refs.values()].sort((a, b) => a.code - b.code),
    cells: rows.filter((r) => refs.has(r.loja)).map((r) => ({ brand: r.marca, store: r.loja, category: r.categoria, qty: num(r.qtd), value: num(r.valor) })),
  };
}

/** Produtos de uma marca e/ou loja com saldo, do maior para o menor, paginado no banco. */
export async function brandStockProducts(filter: { brand: string | null; store: number | null; region: string | null; categories: string[] }, page: number, size: number): Promise<Page<BrandStockProduct>> {
  const safeSize = Math.min(Math.max(size, 5), 100);
  const safePage = Math.max(page, 1);
  const from = `${SOURCE} AND ($3::text IS NULL OR p.marca = $3) AND ($4::int IS NULL OR e.loja = $4) AND ($5::text IS NULL OR l.regiao = $5)`;
  const params = [filter.categories, SKIPPED_SUBCATEGORIES, filter.brand, filter.store, filter.region];
  const [rows, count] = await Promise.all([
    query<{ codigo: string; descricao: string; marca: string; categoria: string; preco: string; qtd: string; lojas: string }>(
      `SELECT p.codigo, p.descricao, p.marca, p.categoria, p.preco, SUM(e.qtd) qtd, COUNT(DISTINCT e.loja) lojas ${from}
       GROUP BY p.codigo, p.descricao, p.marca, p.categoria, p.preco
       ORDER BY SUM(e.qtd) DESC, p.codigo LIMIT $6 OFFSET $7`,
      [...params, safeSize, (safePage - 1) * safeSize],
    ),
    query<{ total: string }>(`SELECT COUNT(DISTINCT e.produto) total ${from}`, params),
  ]);
  return {
    items: rows.map((r) => ({ code: r.codigo, description: r.descricao, brand: r.marca, category: r.categoria, price: num(r.preco), qty: num(r.qtd), stores: num(r.lojas) })),
    page: safePage,
    size: safeSize,
    total: num(count[0]?.total),
  };
}
