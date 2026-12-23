import { query } from "@/lib/inteligencia/db";
import { buildGaps, shortagesOf, type GapReport, type Idle } from "@/lib/inteligencia/gaps";
import { addDays, type Periods } from "@/lib/inteligencia/periods";
import { dataStatus, num, operatingStoreRefs } from "@/lib/inteligencia/reports/common";
import { historyStart } from "@/lib/inteligencia/sync";

/** Armações e solares: o que a loja precisa ter na vitrine (lentes e serviços são sob encomenda). */
const DISPLAY_CATEGORIES = ["ARMACAO", "OCULOS SOLAR"];
/** "Parado" olha sempre 90 dias, para não mudar com o período escolhido na tela. */
const IDLE_DAYS = 90;

/** Gaps de venda, relacionamento, devolução e estoque de cada loja, com a média global. */
export async function gapReport(p: Periods): Promise<GapReport> {
  const yearBefore = addDays(p.from, -365);
  const profileOk = yearBefore >= historyStart();
  const [refs, sales, profile, returns, stock, idle, data] = await Promise.all([
    operatingStoreRefs(),
    query<{ loja: number; receita: string | null; pedidos: string; pedidos_antes: string }>(
      `SELECT loja, SUM(valor) FILTER (WHERE dia BETWEEN $1 AND $2) receita,
              COUNT(DISTINCT pedido) FILTER (WHERE dia BETWEEN $1 AND $2) pedidos, COUNT(DISTINCT pedido) FILTER (WHERE dia BETWEEN $3 AND $4) pedidos_antes
       FROM inteligencia.venda_item WHERE dia BETWEEN $1 AND $2 OR dia BETWEEN $3 AND $4 GROUP BY loja`,
      [p.from, p.to, p.cmpFrom, p.cmpTo],
    ),
    profileOk
      ? query<{ loja: number; clientes: string; voltaram: string; receita: string | null }>(
        `WITH c AS (
           SELECT loja, cliente, SUM(valor) v FROM inteligencia.venda_item WHERE dia BETWEEN $1 AND $2 AND cliente IS NOT NULL GROUP BY loja, cliente
         ), h AS (
           SELECT DISTINCT cliente FROM inteligencia.venda_item WHERE dia >= $3 AND dia < $1 AND cliente IS NOT NULL
         )
         SELECT c.loja, COUNT(*) clientes, COUNT(h.cliente) voltaram, SUM(c.v) FILTER (WHERE h.cliente IS NOT NULL) receita
         FROM c LEFT JOIN h ON h.cliente = c.cliente GROUP BY c.loja`,
        [p.from, p.to, yearBefore],
      )
      : Promise.resolve([]),
    query<{ loja: number; motivo: string | null; valor: string }>("SELECT loja, motivo, SUM(valor) valor FROM inteligencia.devolucao WHERE dia BETWEEN $1 AND $2 GROUP BY loja, motivo", [p.from, p.to]),
    query<{ loja: number; marca: string; categoria: string; estoque: string; vendidas: string; receita: string }>(
      `WITH e AS (
         SELECT e.loja, p.marca, p.categoria, SUM(e.qtd) q FROM inteligencia.estoque e JOIN inteligencia.produto p ON p.codigo = e.produto
         WHERE p.categoria = ANY($3) GROUP BY 1, 2, 3
       ), v AS (
         SELECT loja, marca, categoria, SUM(qtd) q, SUM(valor) r FROM inteligencia.venda_item
         WHERE dia BETWEEN $1 AND $2 AND categoria = ANY($3) GROUP BY 1, 2, 3
       )
       SELECT loja, marca, categoria, COALESCE(e.q, 0) estoque, COALESCE(v.q, 0) vendidas, COALESCE(v.r, 0) receita FROM e FULL JOIN v USING (loja, marca, categoria)`,
      [p.from, p.to, DISPLAY_CATEGORIES],
    ),
    query<{ loja: number; marca: string; categoria: string; pecas: string; valor: string; outras: string }>(
      `WITH s AS (
         SELECT v.loja, v.produto, l.regiao FROM inteligencia.venda_item v JOIN inteligencia.loja l ON l.codigo = v.loja
         WHERE v.dia BETWEEN $1 AND $2 AND v.produto IS NOT NULL AND v.loja IN (SELECT loja FROM inteligencia.estoque) GROUP BY 1, 2, 3
       ), r AS (SELECT DISTINCT regiao, produto FROM s)
       SELECT e.loja, p.marca, p.categoria, SUM(e.qtd) pecas, SUM(e.qtd * p.preco) valor, COALESCE(SUM(e.qtd) FILTER (WHERE r.produto IS NOT NULL), 0) outras
       FROM inteligencia.estoque e
       JOIN inteligencia.produto p ON p.codigo = e.produto
       JOIN inteligencia.loja l ON l.codigo = e.loja
       LEFT JOIN s ON s.loja = e.loja AND s.produto = e.produto
       LEFT JOIN r ON r.regiao = l.regiao AND r.produto = e.produto
       WHERE p.categoria = ANY($3) AND s.produto IS NULL AND e.qtd > 0
       GROUP BY 1, 2, 3 ORDER BY 5 DESC`,
      [addDays(p.to, -(IDLE_DAYS - 1)), p.to, DISPLAY_CATEGORIES],
    ),
    dataStatus(p.from, p.to, p.cmpFrom, p.cmpTo),
  ]);

  const salesOf = new Map(sales.map((r) => [r.loja, r]));
  const profileOf = new Map(profile.map((r) => [r.loja, r]));
  const shortages = shortagesOf(
    stock.flatMap((r) => {
      const ref = refs.get(r.loja);
      return ref ? [{ store: r.loja, region: ref.region, brand: r.marca, category: r.categoria, stock: num(r.estoque), sold: num(r.vendidas), revenue: num(r.receita) }] : [];
    }),
    p.days,
  );
  const idleOf = new Map<number, Idle[]>();
  for (const r of idle) {
    const list = idleOf.get(r.loja) ?? [];
    list.push({ brand: r.marca, category: r.categoria, pieces: num(r.pecas), value: num(r.valor), elsewhere: num(r.outras) });
    idleOf.set(r.loja, list);
  }

  const inputs = [...refs.values()]
    .filter((ref) => salesOf.has(ref.code))
    .map((store) => {
      const s = salesOf.get(store.code)!;
      const c = profileOf.get(store.code);
      const reasons = returns.filter((r) => r.loja === store.code).map((r) => ({ reason: r.motivo, value: num(r.valor) }));
      return {
        store,
        gross: num(s.receita),
        orders: num(s.pedidos),
        ordersCmp: num(s.pedidos_antes),
        customers: num(c?.clientes),
        recurring: num(c?.voltaram),
        recurringRevenue: num(c?.receita),
        returned: reasons.reduce((sum, r) => sum + r.value, 0),
        reasons,
        shortages: shortages.get(store.code) ?? [],
        idle: idleOf.get(store.code) ?? [],
      };
    });
  return { from: p.from, to: p.to, cmpFrom: p.cmpFrom, cmpTo: p.cmpTo, data, profileOk, ...buildGaps(inputs, p.days, p.cmpDays, profileOk) };
}
