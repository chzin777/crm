import { query } from "@/lib/inteligencia/db";
import type { CatStats, IdleItem, Page, StockReport, StoreStock } from "@/lib/inteligencia/types";
import { dataStatus, num, operatingStoreRefs, stockAsOf } from "@/lib/inteligencia/reports/common";

/** Estoque × vendas do período por loja e categoria (o que está parado, o que está curto). */
export async function stockReport(from: string, to: string, days: number): Promise<StockReport> {
  const [refs, stockRows, soldRows, data, at] = await Promise.all([
    operatingStoreRefs(),
    query<{ loja: number; categoria: string; estoque: string; valor: string; parado: string; parado_valor: string }>(
      `WITH s AS (
         SELECT loja, produto FROM inteligencia.venda_item
         WHERE dia BETWEEN $1 AND $2 AND produto IS NOT NULL GROUP BY loja, produto)
       SELECT e.loja, p.categoria, SUM(e.qtd) estoque, SUM(e.qtd * p.preco) valor,
              COALESCE(SUM(e.qtd) FILTER (WHERE s.produto IS NULL), 0) parado,
              COALESCE(SUM(e.qtd * p.preco) FILTER (WHERE s.produto IS NULL), 0) parado_valor
       FROM inteligencia.estoque e
       JOIN inteligencia.produto p ON p.codigo = e.produto
       LEFT JOIN s ON s.loja = e.loja AND s.produto = e.produto
       GROUP BY e.loja, p.categoria`,
      [from, to],
    ),
    query<{ loja: number; categoria: string; qtd: string; valor: string }>(
      `SELECT loja, categoria, SUM(qtd) qtd, SUM(valor) valor FROM inteligencia.venda_item
       WHERE dia BETWEEN $1 AND $2 AND categoria <> 'SERVICOS' GROUP BY loja, categoria`,
      [from, to],
    ),
    dataStatus(from, to),
    stockAsOf(),
  ]);

  const stores = new Map<number, StoreStock>();
  const categories = new Set<string>();
  const cell = (loja: number, categoria: string): CatStats | null => {
    const ref = refs.get(loja);
    if (!ref) return null;
    let s = stores.get(loja);
    if (!s) stores.set(loja, (s = { ...ref, cats: {} }));
    categories.add(categoria);
    return (s.cats[categoria] ??= { stock: 0, stockValue: 0, sold: 0, soldValue: 0, idle: 0, idleValue: 0 });
  };
  for (const r of stockRows) {
    const c = cell(r.loja, r.categoria);
    if (!c) continue;
    c.stock += num(r.estoque);
    c.stockValue += num(r.valor);
    c.idle += num(r.parado);
    c.idleValue += num(r.parado_valor);
  }
  for (const r of soldRows) {
    const c = cell(r.loja, r.categoria);
    if (!c) continue;
    c.sold += num(r.qtd);
    c.soldValue += num(r.valor);
  }
  return { from, to, days, data, stockAt: at, categories: [...categories].sort(), stores: [...stores.values()].sort((a, b) => a.code - b.code) };
}

/** Produtos parados de uma loja (sem venda nela no período), paginado no banco. */
export async function idleItems(store: number, categories: string[], from: string, to: string, page: number, size: number): Promise<Page<IdleItem>> {
  const safeSize = Math.min(Math.max(size, 5), 100);
  const safePage = Math.max(page, 1);
  const where = `e.loja = $1 AND p.categoria = ANY($2)
    AND NOT EXISTS (SELECT 1 FROM inteligencia.venda_item v WHERE v.loja = e.loja AND v.produto = e.produto AND v.dia BETWEEN $3 AND $4)`;
  const [rows, count] = await Promise.all([
    query<{ produto: string; descricao: string; marca: string; categoria: string; qtd: string; valor: string; regiao: string }>(
      `SELECT e.produto, p.descricao, p.marca, p.categoria, e.qtd, e.qtd * p.preco valor,
              (SELECT COALESCE(SUM(v.qtd), 0) FROM inteligencia.venda_item v JOIN inteligencia.loja l ON l.codigo = v.loja
               WHERE v.produto = e.produto AND v.loja <> e.loja AND v.dia BETWEEN $3 AND $4 AND v.loja IN (SELECT loja FROM inteligencia.estoque)
                 AND l.regiao = (SELECT regiao FROM inteligencia.loja WHERE codigo = $1)) regiao
       FROM inteligencia.estoque e JOIN inteligencia.produto p ON p.codigo = e.produto
       WHERE ${where}
       ORDER BY e.qtd * p.preco DESC, e.produto
       LIMIT $5 OFFSET $6`,
      [store, categories, from, to, safeSize, (safePage - 1) * safeSize],
    ),
    query<{ total: string }>(`SELECT count(*) total FROM inteligencia.estoque e JOIN inteligencia.produto p ON p.codigo = e.produto WHERE ${where}`, [store, categories, from, to]),
  ]);
  return {
    items: rows.map((r) => ({ code: r.produto, description: r.descricao, brand: r.marca, category: r.categoria, qty: num(r.qtd), value: num(r.valor), soldRegion: num(r.regiao) })),
    page: safePage,
    size: safeSize,
    total: num(count[0]?.total),
  };
}
