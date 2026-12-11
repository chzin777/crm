import { query } from "@/lib/inteligencia/db";
import type { Periods } from "@/lib/inteligencia/periods";
import { dateBR } from "@/lib/inteligencia/periods";
import { historyStart } from "@/lib/inteligencia/sync";
import type { BrandFactor, CategoryFactor, FactorReport, Insight, Pair, ProfileFactor, RevenueReport, StoreRevenue, Substitution } from "@/lib/inteligencia/types";
import { dataStatus, num, stockAsOf, storeRefs } from "@/lib/inteligencia/reports/common";

/** Faturamento líquido (vendas − devoluções, como o BI do VMSet) por loja nos dois períodos. */
export async function revenueReport(p: Periods): Promise<RevenueReport> {
  const [rows, data, refs] = await Promise.all([
    query<{ loja: number; a: string; b: string; oa: string; ob: string }>(
      `WITH v AS (
         SELECT loja,
           SUM(valor) FILTER (WHERE dia BETWEEN $1 AND $2) AS a,
           SUM(valor) FILTER (WHERE dia BETWEEN $3 AND $4) AS b,
           COUNT(DISTINCT pedido) FILTER (WHERE dia BETWEEN $1 AND $2) AS oa,
           COUNT(DISTINCT pedido) FILTER (WHERE dia BETWEEN $3 AND $4) AS ob
         FROM inteligencia.venda_item
         WHERE dia BETWEEN $1 AND $2 OR dia BETWEEN $3 AND $4
         GROUP BY loja),
       d AS (
         SELECT loja,
           SUM(valor) FILTER (WHERE dia BETWEEN $1 AND $2) AS a,
           SUM(valor) FILTER (WHERE dia BETWEEN $3 AND $4) AS b
         FROM inteligencia.devolucao
         WHERE dia BETWEEN $1 AND $2 OR dia BETWEEN $3 AND $4
         GROUP BY loja)
       SELECT v.loja, COALESCE(v.a, 0) - COALESCE(d.a, 0) AS a, COALESCE(v.b, 0) - COALESCE(d.b, 0) AS b, v.oa, v.ob
       FROM v LEFT JOIN d ON d.loja = v.loja`,
      [p.from, p.to, p.cmpFrom, p.cmpTo],
    ),
    dataStatus(p.from, p.to, p.cmpFrom, p.cmpTo),
    storeRefs(),
  ]);

  const base = rows
    .filter((r) => refs.has(r.loja))
    .map((r) => {
      const revenue = num(r.a);
      const revenueCmp = num(r.b);
      return { ...refs.get(r.loja)!, revenue, revenueCmp, diff: revenue - revenueCmp, pct: revenueCmp > 0 ? (revenue - revenueCmp) / revenueCmp : null, orders: num(r.oa), ordersCmp: num(r.ob) };
    })
    .filter((s) => s.revenue !== 0 || s.revenueCmp !== 0);
  const totalDrop = base.filter((s) => s.diff < 0).reduce((sum, s) => sum + s.diff, 0);
  const totalGrowth = base.filter((s) => s.diff > 0).reduce((sum, s) => sum + s.diff, 0);
  const stores: StoreRevenue[] = base
    .map((s) => ({ ...s, dropShare: s.diff < 0 && totalDrop ? s.diff / totalDrop : null, growthShare: s.diff > 0 && totalGrowth ? s.diff / totalGrowth : null }))
    .sort((a, b) => a.diff - b.diff);

  return {
    from: p.from,
    to: p.to,
    cmpFrom: p.cmpFrom,
    cmpTo: p.cmpTo,
    data,
    total: stores.reduce((s, r) => s + r.revenue, 0),
    totalCmp: stores.reduce((s, r) => s + r.revenueCmp, 0),
    totalDrop,
    totalGrowth,
    stores,
  };
}

const pair = (a: unknown, b: unknown): Pair => ({ a: num(a), b: num(b) });
const pctChange = (x: Pair) => (x.b > 0 ? (x.a - x.b) / x.b : null);
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const pctText = (n: number | null) => (n === null ? "—" : `${n > 0 ? "+" : ""}${(n * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);
const catName: Record<string, string> = { ARMACAO: "armações", "OCULOS SOLAR": "solares", LENTES: "lentes", "LENTES DE CONTATO": "lentes de contato", "LENTE PRONTA": "lentes prontas", ACESSORIOS: "acessórios", SERVICOS: "serviços" };
const cat = (c: string) => catName[c] ?? c.toLowerCase();

/** Fatores da variação de uma loja: volume, ticket, clientes, perfis, categorias, marcas, cobertura e troca de marcas. */
export async function factorReport(p: Periods, storeCode: number): Promise<FactorReport | null> {
  const refs = await storeRefs();
  const store = refs.get(storeCode);
  if (!store) return null;
  const args = [storeCode, p.from, p.to, p.cmpFrom, p.cmpTo];
  const inPeriods = "loja = $1 AND (dia BETWEEN $2 AND $3 OR dia BETWEEN $4 AND $5)";
  const A = "dia BETWEEN $2 AND $3";
  const B = "dia BETWEEN $4 AND $5";

  const [totals, returns, categories, payments, brands, data, asOf, recurrentA, recurrentB] = await Promise.all([
    query<{ ra: string; rb: string; oa: string; ob: string; ca: string; cb: string; qa: string; qb: string }>(
      `SELECT SUM(valor) FILTER (WHERE ${A}) ra, SUM(valor) FILTER (WHERE ${B}) rb,
              COUNT(DISTINCT pedido) FILTER (WHERE ${A}) oa, COUNT(DISTINCT pedido) FILTER (WHERE ${B}) ob,
              COUNT(DISTINCT cliente) FILTER (WHERE ${A}) ca, COUNT(DISTINCT cliente) FILTER (WHERE ${B}) cb,
              SUM(qtd) FILTER (WHERE ${A} AND categoria <> 'SERVICOS') qa, SUM(qtd) FILTER (WHERE ${B} AND categoria <> 'SERVICOS') qb
       FROM inteligencia.venda_item WHERE ${inPeriods}`,
      args,
    ),
    query<{ ra: string; rb: string }>(`SELECT SUM(valor) FILTER (WHERE ${A}) ra, SUM(valor) FILTER (WHERE ${B}) rb FROM inteligencia.devolucao WHERE ${inPeriods}`, args),
    query<{ categoria: string; qa: string; qb: string; ra: string; rb: string }>(
      `SELECT categoria, SUM(qtd) FILTER (WHERE ${A}) qa, SUM(qtd) FILTER (WHERE ${B}) qb, SUM(valor) FILTER (WHERE ${A}) ra, SUM(valor) FILTER (WHERE ${B}) rb
       FROM inteligencia.venda_item WHERE ${inPeriods} GROUP BY categoria`,
      args,
    ),
    query<{ pagamento: string; ca: string; cb: string; ra: string; rb: string }>(
      `SELECT pagamento, COUNT(DISTINCT cliente) FILTER (WHERE ${A}) ca, COUNT(DISTINCT cliente) FILTER (WHERE ${B}) cb, SUM(valor) FILTER (WHERE ${A}) ra, SUM(valor) FILTER (WHERE ${B}) rb
       FROM inteligencia.venda_item WHERE ${inPeriods} GROUP BY pagamento`,
      args,
    ),
    query<{ marca: string; categoria: string; qa: string; qb: string; ra: string; rb: string; estoque: string | null }>(
      `WITH v AS (
         SELECT marca, categoria, SUM(qtd) FILTER (WHERE ${A}) qa, SUM(qtd) FILTER (WHERE ${B}) qb, SUM(valor) FILTER (WHERE ${A}) ra, SUM(valor) FILTER (WHERE ${B}) rb
         FROM inteligencia.venda_item WHERE ${inPeriods} AND categoria <> 'SERVICOS' GROUP BY marca, categoria),
       e AS (
         SELECT p.marca, p.categoria, SUM(e.qtd) estoque FROM inteligencia.estoque e JOIN inteligencia.produto p ON p.codigo = e.produto
         WHERE e.loja = $1 GROUP BY p.marca, p.categoria)
       SELECT v.*, e.estoque FROM v LEFT JOIN e ON e.marca = v.marca AND e.categoria = v.categoria`,
      args,
    ),
    dataStatus(p.from, p.to, p.cmpFrom, p.cmpTo),
    stockAsOf(),
    newVsReturning(storeCode, p.from, p.to),
    newVsReturning(storeCode, p.cmpFrom, p.cmpTo),
  ]);

  const t = totals[0];
  const ret = returns[0];
  const gross = pair(t.ra, t.rb);
  const revenue = { a: gross.a - num(ret.ra), b: gross.b - num(ret.rb) };
  const orders = pair(t.oa, t.ob);
  const ticket = { a: orders.a ? gross.a / orders.a : 0, b: orders.b ? gross.b / orders.b : 0 };
  const customers = pair(t.ca, t.cb);
  const qty = pair(t.qa, t.qb);
  const volumeEffect = (orders.a - orders.b) * ticket.b;
  const ticketEffect = (ticket.a - ticket.b) * orders.a;

  const categoryFactors: CategoryFactor[] = categories
    .map((c) => ({ category: c.categoria, qty: pair(c.qa, c.qb), revenue: pair(c.ra, c.rb) }))
    .sort((x, y) => Math.abs(y.revenue.a - y.revenue.b) - Math.abs(x.revenue.a - x.revenue.b));

  const paymentFactors: ProfileFactor[] = payments
    .map((r) => ({ profile: r.pagamento, customers: pair(r.ca, r.cb), revenue: pair(r.ra, r.rb) }))
    .sort((x, y) => y.revenue.a + y.revenue.b - (x.revenue.a + x.revenue.b));

  const newVsRet: ProfileFactor[] = ["Clientes novos", "Clientes recorrentes"].map((profile, i) => ({
    profile,
    customers: { a: recurrentA[i].customers, b: recurrentB[i].customers },
    revenue: { a: recurrentA[i].revenue, b: recurrentB[i].revenue },
  }));
  // O perfil novo/recorrente olha 12 meses antes do início de cada período: precisa desse histórico sincronizado.
  const profileHistoryOk = shiftYear(p.cmpFrom) >= historyStart();

  const productRevenue = brands.reduce((s, b) => ({ a: s.a + num(b.ra), b: s.b + num(b.rb) }), { a: 0, b: 0 });
  const brandFactors: BrandFactor[] = brands
    .map((b) => {
      const q = pair(b.qa, b.qb);
      const r = pair(b.ra, b.rb);
      const stock = num(b.estoque);
      return {
        brand: b.marca,
        category: b.categoria,
        revenue: r,
        qty: q,
        share: { a: productRevenue.a ? r.a / productRevenue.a : 0, b: productRevenue.b ? r.b / productRevenue.b : 0 },
        stock,
        coverDays: q.a > 0 ? stock / (q.a / p.days) : null,
      };
    })
    .sort((x, y) => x.revenue.a - x.revenue.b - (y.revenue.a - y.revenue.b));

  const substitutions = brandSubstitutions(brands);
  const trend: FactorReport["trend"] = revenue.b > 0 && Math.abs((revenue.a - revenue.b) / revenue.b) < 0.02 ? "estavel" : revenue.a < revenue.b ? "queda" : "crescimento";

  const report: FactorReport = {
    store,
    from: p.from,
    to: p.to,
    cmpFrom: p.cmpFrom,
    cmpTo: p.cmpTo,
    data,
    trend,
    revenue,
    orders,
    ticket,
    customers,
    qty,
    volumeEffect,
    ticketEffect,
    categories: categoryFactors,
    newVsReturning: newVsRet,
    payment: paymentFactors,
    profileHistoryOk,
    brands: brandFactors,
    substitutions,
    stockAsOf: asOf,
    insights: [],
  };
  report.insights = insights(report, p);
  return report;
}

const shiftYear = (s: string) => `${Number(s.slice(0, 4)) - 1}${s.slice(4)}`;

/** Clientes do período que já tinham comprado (qualquer loja) nos 12 meses anteriores = recorrentes. */
async function newVsReturning(store: number, from: string, to: string) {
  const rows = await query<{ recorrente: boolean; clientes: string; receita: string }>(
    `WITH c AS (
       SELECT cliente, SUM(valor) v FROM inteligencia.venda_item
       WHERE loja = $1 AND dia BETWEEN $2 AND $3 AND cliente IS NOT NULL GROUP BY cliente)
     SELECT EXISTS (SELECT 1 FROM inteligencia.venda_item h WHERE h.cliente = c.cliente AND h.dia >= $2::date - 365 AND h.dia < $2::date) AS recorrente,
            COUNT(*) clientes, SUM(v) receita
     FROM c GROUP BY 1`,
    [store, from, to],
  );
  const pick = (recurrent: boolean) => {
    const r = rows.find((x) => x.recorrente === recurrent);
    return { customers: num(r?.clientes), revenue: num(r?.receita) };
  };
  return [pick(false), pick(true)];
}

/** Na mesma categoria, marcas que perderam ≥ 3 p.p. de participação enquanto outras ganharam ≥ 3 p.p. */
function brandSubstitutions(brands: { marca: string; categoria: string; ra: string; rb: string }[]): Substitution[] {
  const byCat = new Map<string, { marca: string; a: number; b: number }[]>();
  for (const b of brands) {
    const list = byCat.get(b.categoria) ?? [];
    list.push({ marca: b.marca, a: num(b.ra), b: num(b.rb) });
    byCat.set(b.categoria, list);
  }
  const result: Substitution[] = [];
  for (const [category, list] of byCat) {
    const ta = list.reduce((s, x) => s + x.a, 0);
    const tb = list.reduce((s, x) => s + x.b, 0);
    if (ta <= 0 || tb <= 0) continue;
    const moves = list.map((x) => ({ brand: x.marca, pp: (x.a / ta - x.b / tb) * 100 }));
    const lost = moves.filter((m) => m.pp <= -3).sort((x, y) => x.pp - y.pp).slice(0, 4);
    const gained = moves.filter((m) => m.pp >= 3).sort((x, y) => y.pp - x.pp).slice(0, 4);
    if (lost.length && gained.length) result.push({ category, lost, gained });
  }
  return result;
}

/** Leitura automática: só afirma o que os números mostram e avisa quando não dá para concluir. */
function insights(r: FactorReport, p: Periods): Insight[] {
  const out: Insight[] = [];
  const cmpLabel = `${dateBR(p.cmpFrom)} a ${dateBR(p.cmpTo)}`;
  if (!r.data.complete) out.push({ kind: "sem-dados", text: `Ainda há ${r.data.missing + r.data.missingCmp} dia(s) dos períodos sendo sincronizados com o VMSet: os números podem mudar.` });
  if (r.revenue.b <= 0) {
    out.push({ kind: "sem-dados", text: `A loja não teve venda em ${cmpLabel}: não há base para comparar.` });
    return out;
  }
  const diff = r.revenue.a - r.revenue.b;
  const pct = diff / r.revenue.b;
  const isDrop = diff < 0;
  if (Math.abs(pct) < 0.02) out.push({ kind: "sem-dados", text: `Variação de ${pctText(pct)}: pequena demais para apontar uma causa.` });
  if (r.orders.b < 30) out.push({ kind: "alerta", text: `Só ${r.orders.b} venda(s) no período de comparação: base pequena, a variação pode ser acaso.` });

  // Volume × ticket
  const vol = r.volumeEffect;
  const tic = r.ticketEffect;
  const ordersPct = pctChange(r.orders);
  const ticketPct = pctChange(r.ticket);
  if (Math.abs(vol) >= Math.abs(tic)) {
    out.push({ kind: "fator", text: `${isDrop ? "A queda" : "O crescimento"} veio principalmente do número de vendas (${r.orders.b} → ${r.orders.a}, ${pctText(ordersPct)}): ${brl(vol)} de efeito. O ticket médio respondeu por ${brl(tic)} (${pctText(ticketPct)}).` });
  } else {
    out.push({ kind: "fator", text: `${isDrop ? "A queda" : "O crescimento"} veio principalmente do ticket médio (${brl(r.ticket.b)} → ${brl(r.ticket.a)}, ${pctText(ticketPct)}): ${brl(tic)} de efeito. O número de vendas respondeu por ${brl(vol)} (${pctText(ordersPct)}).` });
  }

  // Clientes e perfis
  const custPct = pctChange(r.customers);
  if (custPct !== null && Math.abs(custPct) >= 0.05) out.push({ kind: "fator", text: `Clientes atendidos: ${r.customers.b} → ${r.customers.a} (${pctText(custPct)}).` });
  if (r.profileHistoryOk) {
    const moved = [...r.newVsReturning].sort((x, y) => (isDrop ? x.revenue.a - x.revenue.b - (y.revenue.a - y.revenue.b) : y.revenue.a - y.revenue.b - (x.revenue.a - x.revenue.b)))[0];
    if (moved && Math.abs(moved.revenue.a - moved.revenue.b) > Math.abs(diff) * 0.3) {
      out.push({ kind: "fator", text: `${moved.profile} foram o perfil que mais ${isDrop ? "caiu" : "cresceu"}: ${moved.customers.b} → ${moved.customers.a} clientes, ${brl(moved.revenue.a - moved.revenue.b)} de faturamento.` });
    }
  } else {
    out.push({ kind: "sem-dados", text: "Histórico insuficiente para separar clientes novos e recorrentes nesse período (são precisos 12 meses antes da comparação)." });
  }
  const pay = [...r.payment].sort((x, y) => (isDrop ? x.revenue.a - x.revenue.b - (y.revenue.a - y.revenue.b) : y.revenue.a - y.revenue.b - (x.revenue.a - x.revenue.b)))[0];
  if (pay && Math.abs(pay.revenue.a - pay.revenue.b) > Math.abs(diff) * 0.4 && Math.sign(pay.revenue.a - pay.revenue.b) === Math.sign(diff)) {
    out.push({ kind: "fator", text: `Clientes que pagam com ${pay.profile.toLowerCase()} concentram ${isDrop ? "a queda" : "o crescimento"}: ${brl(pay.revenue.a - pay.revenue.b)}.${isDrop && pay.profile.startsWith("Crediário") ? " Vale olhar a aprovação de crédito no período." : ""}` });
  }

  // Categorias
  const cats = r.categories.filter((c) => Math.sign(c.revenue.a - c.revenue.b) === Math.sign(diff) && Math.abs(c.revenue.a - c.revenue.b) > Math.abs(diff) * 0.15).slice(0, 2);
  for (const c of cats) {
    out.push({ kind: "fator", text: `${cat(c.category).replace(/^./, (x) => x.toUpperCase())}: ${brl(c.revenue.a - c.revenue.b)} (${Math.round(c.qty.b)} → ${Math.round(c.qty.a)} peças).` });
  }

  // Marcas + cobertura
  const brandMoves = isDrop ? r.brands.slice(0, 3) : [...r.brands].reverse().slice(0, 3);
  for (const b of brandMoves) {
    const delta = b.revenue.a - b.revenue.b;
    if (Math.sign(delta) !== Math.sign(diff) || Math.abs(delta) < Math.abs(diff) * 0.08) continue;
    const cover = b.coverDays === null ? `${b.stock} peças em estoque, sem venda no período (cobertura não calculável pela média)` : `cobertura de ${Math.round(b.coverDays)} dias (${b.stock} peças)`;
    if (isDrop && b.stock <= 2) {
      out.push({ kind: "fator", text: `${b.brand} (${cat(b.category)}) caiu ${brl(-delta)} e a loja está praticamente sem estoque dela (${b.stock} peças): possível falta de produto.` });
    } else if (isDrop && b.coverDays !== null && b.coverDays < 60) {
      out.push({ kind: "fator", text: `${b.brand} (${cat(b.category)}) caiu ${brl(-delta)} com ${cover}: estoque curto pode ter limitado a venda.` });
    } else if (isDrop && b.coverDays === null) {
      out.push({ kind: "fator", text: `${b.brand} (${cat(b.category)}) caiu ${brl(-delta)}: não vendeu no período, com ${cover}.` });
    } else if (isDrop) {
      out.push({ kind: "fator", text: `${b.brand} (${cat(b.category)}) caiu ${brl(-delta)} mesmo com ${cover}: não parece falta de produto.` });
    } else if (b.coverDays !== null && b.coverDays < 120) {
      out.push({ kind: "oportunidade", text: `${b.brand} (${cat(b.category)}) cresceu ${brl(delta)} e tem só ${cover}: repor para manter o ritmo.` });
    } else {
      out.push({ kind: "fator", text: `${b.brand} (${cat(b.category)}) cresceu ${brl(delta)} (${cover}).` });
    }
  }

  // Substituição de marcas
  for (const s of r.substitutions.slice(0, 2)) {
    out.push({
      kind: "fator",
      text: `Troca de marcas em ${cat(s.category)}: ${s.lost.map((x) => `${x.brand} ${x.pp.toFixed(1).replace(".", ",")} p.p.`).join(", ")} perderam espaço para ${s.gained.map((x) => `${x.brand} +${x.pp.toFixed(1).replace(".", ",")} p.p.`).join(", ")}`,
    });
  }

  if (!isDrop) {
    const growing = r.categories.filter((c) => c.revenue.a > c.revenue.b).map((c) => cat(c.category));
    if (growing.length) out.push({ kind: "oportunidade", text: `Manter exposição e estoque em ${growing.slice(0, 3).join(", ")}, as categorias que puxaram o resultado.` });
  }
  if (out.filter((x) => x.kind === "fator").length <= 1) out.push({ kind: "sem-dados", text: "Os dados de venda não mostram um motivo claro além do volume/ticket: fatores externos (equipe, fluxo da loja, obras, campanhas) não estão nesta base." });
  return out;
}
