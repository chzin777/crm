import { query } from "@/lib/inteligencia/db";
import { addDays, daysBetween, type Periods } from "@/lib/inteligencia/periods";
import { revenueReport } from "@/lib/inteligencia/reports/revenue";
import { num, SHELF_CATEGORIES, stockAsOf } from "@/lib/inteligencia/reports/common";
import type { DayPoint, OverviewReport, Slice, Totals } from "@/lib/inteligencia/types";

const A = "dia BETWEEN $1 AND $2";
const B = "dia BETWEEN $3 AND $4";

/**
 * Raio X da empresa no período: totais, série diária contra a comparação, regiões, categorias, pagamento e estoque.
 * Estoque parado = peças de marca × categoria que a loja não vendeu nenhuma vez no período (mesma regra da reposição).
 */
export async function overviewReport(p: Periods, region: string | null = null): Promise<OverviewReport> {
  // Região: $5 nas consultas de venda (vazio = rede toda).
  const args = [p.from, p.to, p.cmpFrom, p.cmpTo, region ?? ""];
  const inRegion = "($5 = '' OR loja IN (SELECT codigo FROM inteligencia.loja WHERE regiao = $5))";
  const BOTH = `(${A} OR ${B}) AND ${inRegion}`;
  const [revenue, totals, returns, daily, dailyReturns, regions, categories, payments, stock, asOf] = await Promise.all([
    revenueReport(p),
    query<Record<string, string>>(
      `SELECT SUM(valor) FILTER (WHERE ${A}) ga, SUM(valor) FILTER (WHERE ${B}) gb,
              COUNT(DISTINCT (loja, pedido)) FILTER (WHERE ${A}) oa, COUNT(DISTINCT (loja, pedido)) FILTER (WHERE ${B}) ob,
              SUM(qtd) FILTER (WHERE ${A} AND categoria <> 'SERVICOS') qa, SUM(qtd) FILTER (WHERE ${B} AND categoria <> 'SERVICOS') qb,
              COUNT(DISTINCT cliente) FILTER (WHERE ${A}) ca, COUNT(DISTINCT cliente) FILTER (WHERE ${B}) cb
       FROM inteligencia.venda_item WHERE ${BOTH}`,
      args,
    ),
    query<Record<string, string>>(`SELECT SUM(valor) FILTER (WHERE ${A}) ra, SUM(valor) FILTER (WHERE ${B}) rb FROM inteligencia.devolucao WHERE ${BOTH}`, args),
    query<{ dia: string; v: string }>(`SELECT to_char(dia, 'YYYY-MM-DD') dia, SUM(valor) v FROM inteligencia.venda_item WHERE ${BOTH} GROUP BY dia`, args),
    query<{ dia: string; v: string }>(`SELECT to_char(dia, 'YYYY-MM-DD') dia, SUM(valor) v FROM inteligencia.devolucao WHERE ${BOTH} GROUP BY dia`, args),
    query<{ k: string; a: string; b: string }>(
      `SELECT l.regiao k, SUM(v.valor) FILTER (WHERE ${A}) a, SUM(v.valor) FILTER (WHERE ${B}) b
       FROM inteligencia.venda_item v JOIN inteligencia.loja l ON l.codigo = v.loja WHERE (${A} OR ${B}) AND ($5 = '' OR l.regiao = $5) GROUP BY l.regiao`,
      args,
    ),
    query<{ k: string; a: string; b: string }>(
      `SELECT categoria k, SUM(valor) FILTER (WHERE ${A}) a, SUM(valor) FILTER (WHERE ${B}) b FROM inteligencia.venda_item WHERE ${BOTH} GROUP BY categoria`,
      args,
    ),
    query<{ k: string; a: string; b: string }>(
      `SELECT pagamento k, SUM(valor) FILTER (WHERE ${A}) a, SUM(valor) FILTER (WHERE ${B}) b FROM inteligencia.venda_item WHERE ${BOTH} GROUP BY pagamento`,
      args,
    ),
    query<Record<string, string>>(
      `WITH vendidos AS (
         SELECT DISTINCT v.loja, p.marca, p.categoria FROM inteligencia.venda_item v JOIN inteligencia.produto p ON p.codigo = v.produto
         WHERE v.dia BETWEEN $1 AND $2 AND ($3 = '' OR v.loja IN (SELECT codigo FROM inteligencia.loja WHERE regiao = $3))),
       e AS (
         SELECT e.loja, e.qtd, e.qtd * COALESCE(p.preco, 0) valor, (s.loja IS NULL) parado
         FROM inteligencia.estoque e JOIN inteligencia.produto p ON p.codigo = e.produto
         LEFT JOIN vendidos s ON s.loja = e.loja AND s.marca = p.marca AND s.categoria = p.categoria
         WHERE e.qtd > 0 AND p.categoria = ANY($4::text[]) AND ($3 = '' OR e.loja IN (SELECT codigo FROM inteligencia.loja WHERE regiao = $3))),
       lojas AS (
         SELECT e.loja FROM e GROUP BY e.loja
         HAVING NOT EXISTS (SELECT 1 FROM inteligencia.venda_item v WHERE v.loja = e.loja AND v.dia BETWEEN $1 AND $2))
       SELECT SUM(qtd) pecas, SUM(valor) valor, SUM(qtd) FILTER (WHERE parado) pecas_paradas, SUM(valor) FILTER (WHERE parado) valor_parado,
              (SELECT count(*) FROM lojas) lojas_sem_venda
       FROM e`,
      [p.from, p.to, region ?? "", SHELF_CATEGORIES],
    ),
    stockAsOf(),
  ]);

  const t = totals[0];
  const r = returns[0];
  const make = (g: string, ret: string, o: string, q: string, c: string): Totals => {
    const gross = num(g);
    const orders = num(o);
    return { revenue: gross - num(ret), gross, returns: num(ret), orders, ticket: orders ? gross / orders : 0, pieces: num(q), customers: num(c) };
  };

  const byDay = new Map<string, number>();
  for (const d of daily) byDay.set(d.dia, num(d.v));
  for (const d of dailyReturns) byDay.set(d.dia, (byDay.get(d.dia) ?? 0) - num(d.v));
  const cmpDays = daysBetween(p.cmpFrom, p.cmpTo);
  const series: DayPoint[] = Array.from({ length: p.days }, (_, i) => {
    const day = addDays(p.from, i);
    const dayCmp = i < cmpDays ? addDays(p.cmpFrom, i) : null;
    return { i, day, dayCmp, a: byDay.get(day) ?? 0, b: dayCmp ? byDay.get(dayCmp) ?? 0 : null };
  });

  const slices = (rows: { k: string; a: string; b: string }[]): Slice[] =>
    rows.map((x) => ({ key: x.k ?? "Outros", a: num(x.a), b: num(x.b) })).filter((x) => x.a || x.b).sort((x, y) => y.a - x.a);
  const s = stock[0];

  return {
    from: p.from,
    to: p.to,
    cmpFrom: p.cmpFrom,
    cmpTo: p.cmpTo,
    days: p.days,
    data: revenue.data,
    totals: { a: make(t.ga, r.ra, t.oa, t.qa, t.ca), b: make(t.gb, r.rb, t.ob, t.qb, t.cb) },
    daily: series,
    regions: slices(regions),
    categories: slices(categories),
    payments: slices(payments),
    stores: region ? revenue.stores.filter((x) => x.region === region) : revenue.stores,
    stock: { pieces: num(s.pecas), value: num(s.valor), idlePieces: num(s.pecas_paradas), idleValue: num(s.valor_parado), storesWithoutSales: num(s.lojas_sem_venda) },
    stockAsOf: asOf,
  };
}
