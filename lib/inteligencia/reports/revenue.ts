import { query } from "@/lib/inteligencia/db";
import type { Periods } from "@/lib/inteligencia/periods";
import { dateBR } from "@/lib/inteligencia/periods";
import { historyStart } from "@/lib/inteligencia/sync";
import { returnsFactor } from "@/lib/inteligencia/return-reasons";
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
const catName: Record<string, string> = { ARMACAO: "armações", "OCULOS SOLAR": "óculos solares", LENTES: "lentes", "LENTES DE CONTATO": "lentes de contato", "LENTE PRONTA": "lentes prontas", ACESSORIOS: "acessórios", SERVICOS: "serviços" };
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

  const [totals, returns, returnOrders, returnTotals, categories, payments, brands, data, asOf, recurrentA, recurrentB] = await Promise.all([
    query<{ ra: string; rb: string; oa: string; ob: string; ca: string; cb: string; qa: string; qb: string }>(
      `SELECT SUM(valor) FILTER (WHERE ${A}) ra, SUM(valor) FILTER (WHERE ${B}) rb,
              COUNT(DISTINCT pedido) FILTER (WHERE ${A}) oa, COUNT(DISTINCT pedido) FILTER (WHERE ${B}) ob,
              COUNT(DISTINCT cliente) FILTER (WHERE ${A}) ca, COUNT(DISTINCT cliente) FILTER (WHERE ${B}) cb,
              SUM(qtd) FILTER (WHERE ${A} AND categoria <> 'SERVICOS') qa, SUM(qtd) FILTER (WHERE ${B} AND categoria <> 'SERVICOS') qb
       FROM inteligencia.venda_item WHERE ${inPeriods}`,
      args,
    ),
    query<{ motivo: string | null; categoria: string; va: string; vb: string; qa: string; qb: string }>(
      `SELECT motivo, categoria, SUM(valor) FILTER (WHERE ${A}) va, SUM(valor) FILTER (WHERE ${B}) vb, SUM(qtd) FILTER (WHERE ${A}) qa, SUM(qtd) FILTER (WHERE ${B}) qb
       FROM inteligencia.devolucao WHERE ${inPeriods} GROUP BY motivo, categoria`,
      args,
    ),
    query<{ motivo: string | null; oa: string; ob: string }>(
      `SELECT motivo, COUNT(DISTINCT pedido) FILTER (WHERE ${A}) oa, COUNT(DISTINCT pedido) FILTER (WHERE ${B}) ob FROM inteligencia.devolucao WHERE ${inPeriods} GROUP BY motivo`,
      args,
    ),
    query<{ oa: string; ob: string }>(`SELECT COUNT(DISTINCT pedido) FILTER (WHERE ${A}) oa, COUNT(DISTINCT pedido) FILTER (WHERE ${B}) ob FROM inteligencia.devolucao WHERE ${inPeriods}`, args),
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
  const gross = pair(t.ra, t.rb);
  const returned = returnsFactor(
    returns.map((r) => ({ motivo: r.motivo, categoria: r.categoria, va: num(r.va), vb: num(r.vb), qa: num(r.qa), qb: num(r.qb) })),
    returnOrders.map((r) => ({ motivo: r.motivo, oa: num(r.oa), ob: num(r.ob) })),
    pair(returnTotals[0]?.oa, returnTotals[0]?.ob),
    gross,
  );
  const revenue = { a: gross.a - returned.value.a, b: gross.b - returned.value.b };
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
    returns: returned,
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

const intBR = (n: number) => Math.round(n).toLocaleString("pt-BR");
const pctAbs = (n: number) => `${Math.abs(n * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const capital = (t: string) => t.replace(/^./, (x) => x.toUpperCase());
/** "40 a mais (+14%)" / "12 a menos (−8%)". */
const moreLess = (a: number, b: number, unit = "") => {
  const d = a - b;
  if (Math.round(d) === 0) return "a mesma quantidade de antes";
  const share = b > 0 ? ` (${d > 0 ? "+" : "−"}${pctAbs(d / b)})` : "";
  return `${intBR(Math.abs(d))}${unit} a ${d > 0 ? "mais" : "menos"}${share}`;
};
const moneyMove = (d: number) => `${d >= 0 ? "+" : "−"}${brl(Math.abs(d))}`;

/**
 * Leitura automática em linguagem de gente: começa pelo resultado, diz o principal motivo e depois os detalhes.
 * Só afirma o que os números mostram e avisa quando não dá para concluir.
 */
function insights(r: FactorReport, p: Periods): Insight[] {
  const out: Insight[] = [];
  const cmpLabel = `${dateBR(p.cmpFrom)} a ${dateBR(p.cmpTo)}`;
  const before = `no período de comparação (${cmpLabel})`;
  if (!r.data.complete) out.push({ area: "geral", kind: "sem-dados", text: `Ainda faltam ${r.data.missing + r.data.missingCmp} dia(s) de vendas chegarem do VMSet, então os números podem mudar um pouco.` });
  if (r.revenue.b <= 0) {
    out.push({ area: "geral", kind: "sem-dados", text: `A loja não vendeu nada ${before}, então não dá para comparar.` });
    return out;
  }
  const diff = r.revenue.a - r.revenue.b;
  const pct = diff / r.revenue.b;
  const isDrop = diff < 0;
  const upDown = isDrop ? "caiu" : "subiu";

  if (Math.abs(pct) < 0.02) {
    out.push({ area: "geral", kind: "sem-dados", text: `O faturamento ficou praticamente igual ao ${before.replace(/^no /, "")}: ${brl(r.revenue.a)}, variação de só ${pctText(pct)}. Não há um motivo forte para apontar.` });
  } else {
    out.push({ area: "geral", kind: "fator", text: `O faturamento ${upDown} ${pctAbs(pct)}: foram ${brl(r.revenue.a)}, ${brl(Math.abs(diff))} a ${isDrop ? "menos" : "mais"} que ${before}.` });
  }
  if (r.orders.b < 30) out.push({ area: "geral", kind: "alerta", text: `Atenção: o período de comparação teve só ${r.orders.b} venda(s). Com tão pouco movimento, a diferença pode ser coincidência.` });

  // Principal motivo: mais/menos vendas ou vendas mais caras/baratas
  const vol = r.volumeEffect;
  const tic = r.ticketEffect;
  const ticketPct = pctChange(r.ticket);
  const ticketLine = `Cada venda saiu em média por ${brl(r.ticket.a)} (antes ${brl(r.ticket.b)}${ticketPct === null ? "" : `, ${pctText(ticketPct)}`}).`;
  if (Math.abs(vol) >= Math.abs(tic)) {
    out.push({
      area: "venda", kind: "fator",
      text: `O principal motivo foi o número de vendas: foram ${intBR(r.orders.a)} vendas, ${moreLess(r.orders.a, r.orders.b)} que ${before}. ${ticketLine}`,
    });
  } else {
    out.push({
      area: "venda", kind: "fator",
      text: `O principal motivo foi o valor de cada venda (ticket médio): em média ${brl(r.ticket.a)} por venda, contra ${brl(r.ticket.b)} antes${ticketPct === null ? "" : ` (${pctText(ticketPct)})`}. O número de vendas foi ${intBR(r.orders.a)}, ${moreLess(r.orders.a, r.orders.b)}.`,
    });
  }

  // Clientes e perfil (novos x recorrentes)
  const custPct = pctChange(r.customers);
  if (custPct !== null && Math.abs(custPct) >= 0.05) out.push({ area: "relacionamento", kind: "fator", text: `A loja atendeu ${intBR(r.customers.a)} clientes, ${moreLess(r.customers.a, r.customers.b)} que ${before}.` });
  if (r.profileHistoryOk) {
    const moved = [...r.newVsReturning].sort((x, y) => (isDrop ? x.revenue.a - x.revenue.b - (y.revenue.a - y.revenue.b) : y.revenue.a - y.revenue.b - (x.revenue.a - x.revenue.b)))[0];
    if (moved && Math.abs(moved.revenue.a - moved.revenue.b) > Math.abs(diff) * 0.3) {
      const who = moved.profile.toLowerCase().startsWith("clientes novos") ? "clientes novos" : "clientes que já compravam na loja (recorrentes)";
      const d = moved.revenue.a - moved.revenue.b;
      out.push({
        area: "relacionamento", kind: "fator",
        text: `Os ${who} foram o perfil que mais ${isDrop ? "caiu" : "cresceu"}: ${intBR(moved.customers.a)} clientes, ${moreLess(moved.customers.a, moved.customers.b)}. Só eles ${isDrop ? "compraram" : "trouxeram"} ${brl(moved.revenue.a)} em vendas (${moneyMove(d)} em relação a antes).`,
      });
    }
  } else {
    out.push({ area: "relacionamento", kind: "sem-dados", text: "Ainda não dá para separar clientes novos de clientes que já compravam: para isso é preciso ter 12 meses de histórico antes do período de comparação." });
  }

  // O que mais vendeu
  const top = [...r.categories].filter((c) => c.category !== "SERVICOS").sort((x, y) => y.revenue.a - x.revenue.a)[0];
  if (top && top.revenue.a > 0) {
    const share = r.revenue.a > 0 ? ` (${pctAbs(top.revenue.a / r.revenue.a)} do faturamento)` : "";
    out.push({ area: "estoque", kind: "fator", text: `O que mais vendeu foram ${cat(top.category)}: ${brl(top.revenue.a)}${share}, com ${intBR(top.qty.a)} peças vendidas.` });
  }

  // Forma de pagamento
  const pay = [...r.payment].sort((x, y) => (isDrop ? x.revenue.a - x.revenue.b - (y.revenue.a - y.revenue.b) : y.revenue.a - y.revenue.b - (x.revenue.a - x.revenue.b)))[0];
  if (pay && Math.abs(pay.revenue.a - pay.revenue.b) > Math.abs(diff) * 0.4 && Math.sign(pay.revenue.a - pay.revenue.b) === Math.sign(diff)) {
    out.push({
      area: "venda", kind: "fator",
      text: `Quem pagou com ${pay.profile.toLowerCase()} ${isDrop ? "comprou bem menos" : "puxou o crescimento"}: ${moneyMove(pay.revenue.a - pay.revenue.b)} em relação a antes.${isDrop && pay.profile.startsWith("Crediário") ? " Vale conferir se houve mais crédito recusado no período." : ""}`,
    });
  }

  // Categorias que explicam a variação
  const cats = r.categories.filter((c) => Math.sign(c.revenue.a - c.revenue.b) === Math.sign(diff) && Math.abs(c.revenue.a - c.revenue.b) > Math.abs(diff) * 0.15).slice(0, 2);
  for (const c of cats) {
    const d = c.revenue.a - c.revenue.b;
    out.push({ area: "estoque", kind: "fator", text: `As vendas de ${cat(c.category)} ${d < 0 ? "caíram" : "subiram"} ${brl(Math.abs(d))}: foram ${intBR(c.qty.a)} peças, contra ${intBR(c.qty.b)} antes.` });
  }

  // Marcas + estoque
  const brandMoves = isDrop ? r.brands.slice(0, 3) : [...r.brands].reverse().slice(0, 3);
  for (const b of brandMoves) {
    const delta = b.revenue.a - b.revenue.b;
    if (Math.sign(delta) !== Math.sign(diff) || Math.abs(delta) < Math.abs(diff) * 0.08) continue;
    const name = `${b.brand} (${cat(b.category)})`;
    const days = b.coverDays === null ? null : Math.round(b.coverDays);
    if (isDrop && b.stock <= 2) {
      out.push({ area: "estoque", kind: "fator", text: `${name} vendeu ${brl(-delta)} a menos e a loja está praticamente sem essa marca no estoque (${b.stock} peça${b.stock === 1 ? "" : "s"}). Provavelmente faltou produto.` });
    } else if (isDrop && days !== null && days < 60) {
      out.push({ area: "estoque", kind: "fator", text: `${name} vendeu ${brl(-delta)} a menos. O estoque dela dá para só ${days} dias (${b.stock} peças), pouco produto pode ter atrapalhado.` });
    } else if (isDrop && days === null) {
      out.push({ area: "estoque", kind: "fator", text: `${name} vendeu ${brl(-delta)} a menos e não teve nenhuma venda no período, mesmo com ${b.stock} peças na loja.` });
    } else if (isDrop) {
      out.push({ area: "estoque", kind: "fator", text: `${name} vendeu ${brl(-delta)} a menos, mesmo com estoque para ${days} dias (${b.stock} peças). Não foi falta de produto.` });
    } else if (days !== null && days < 120) {
      out.push({ area: "estoque", kind: "oportunidade", text: `${name} vendeu ${brl(delta)} a mais, mas o estoque dá para só ${days} dias (${b.stock} peças). Vale repor para não perder venda.` });
    } else {
      out.push({ area: "estoque", kind: "fator", text: `${name} vendeu ${brl(delta)} a mais${days !== null ? ` e tem estoque para ${days} dias` : ""}.` });
    }
  }

  // Troca de marcas preferidas
  const names = (list: { brand: string }[]) => {
    const all = list.map((x) => x.brand);
    return all.length > 1 ? `${all.slice(0, -1).join(", ")} e ${all[all.length - 1]}` : all[0];
  };
  for (const s of r.substitutions.slice(0, 2)) {
    out.push({ area: "estoque", kind: "fator", text: `Em ${cat(s.category)}, os clientes trocaram de marca: ${names(s.lost)} ${s.lost.length > 1 ? "perderam" : "perdeu"} espaço e ${names(s.gained)} ${s.gained.length > 1 ? "ganharam" : "ganhou"}.` });
  }

  if (!isDrop) {
    const growing = r.categories.filter((c) => c.revenue.a > c.revenue.b).map((c) => cat(c.category));
    if (growing.length) out.push({ area: "estoque", kind: "oportunidade", text: `Para manter o ritmo, mantenha bem expostos e com estoque: ${capital(growing.slice(0, 3).join(", "))}.` });
  }
  if (out.filter((x) => x.kind === "fator").length <= 2) out.push({ area: "geral", kind: "sem-dados", text: "Pelas vendas não aparece outro motivo claro. Coisas fora do sistema (equipe, movimento da rua, obras, campanhas) podem ter influenciado." });

  // Devoluções: quanto pesaram e o motivo que mais apareceu
  const ret = r.returns;
  if (ret.value.a > 0) {
    const main = ret.reasons[0];
    out.push({
      area: "devolucao", kind: ret.rate.a - ret.rate.b >= 0.01 ? "alerta" : "fator",
      text: `As devoluções somaram ${brl(ret.value.a)}, ${pctAbs(ret.rate.a)} das vendas (antes ${pctAbs(ret.rate.b)}). O motivo que mais pesou foi "${main.reason}": ${brl(main.value.a)} em ${intBR(main.orders.a)} pedido${main.orders.a === 1 ? "" : "s"}.`,
    });
  }
  return out;
}
