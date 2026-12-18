/**
 * Gaps das lojas (puro, sem banco): quanto cada loja deixa na mesa por mês em relação à média global (todas as lojas)
 * ou ao período de comparação, e o que fazer. Valores em R$ por 30 dias, sempre estimativa. Os gaps se sobrepõem em
 * parte: nunca são somados entre si.
 */
import type { DataStatus, StoreRef } from "@/lib/inteligencia/types";
import { NO_REASON, reasonLabel } from "@/lib/inteligencia/return-reasons";

export type GapKind = "ticket" | "volume" | "recorrencia" | "devolucao" | "falta";
export type GapArea = "venda" | "relacionamento" | "devolucao" | "estoque";
export const GAP_AREA: Record<GapKind, GapArea> = { ticket: "venda", volume: "venda", recorrencia: "relacionamento", devolucao: "devolucao", falta: "estoque" };
export const GAP_TITLE: Record<GapKind, string> = {
  ticket: "Ticket médio abaixo da média",
  volume: "Menos vendas que antes",
  recorrencia: "Poucos clientes voltando",
  devolucao: "Devoluções acima da média",
  falta: "Falta de produto que vende",
};

/** value: R$ por mês; current × target: os dois números que mostram o problema; cause: o que mais pesa; steps: como resolver. */
export type Gap = { kind: GapKind; value: number; current: number; target: number; cause: string | null; steps: string[] };
/** Marca/categoria sem peças para os próximos 30 dias no ritmo atual. transfer: peças que sobram em lojas da mesma região. */
export type Shortage = { brand: string; category: string; missing: number; value: number; transfer: number };
/** Peças sem venda na loja em 90 dias, a preço de venda. elsewhere: peças de modelos que vendem em outra loja da região. */
export type Idle = { brand: string; category: string; pieces: number; value: number; elsewhere: number };
/** Somas do período (orders e ordersCmp já em vendas por mês ficam em perMonth e perMonthCmp). */
export type StoreTotals = { gross: number; orders: number; perMonth: number; perMonthCmp: number; customers: number; recurring: number; returned: number };
export type StoreGaps = StoreRef & { measurable: boolean; reason: { label: string; value: number } | null; totals: StoreTotals; gaps: Gap[]; shortages: Shortage[]; idle: Idle[] };
/** Médias globais: todas as lojas somadas, as mesmas para qualquer região filtrada. */
export type GapRefs = { ticket: number; returns: number; recurring: number };
export type GapReport = { from: string; to: string; cmpFrom: string; cmpTo: string; data: DataStatus; profileOk: boolean; refs: GapRefs; stores: StoreGaps[] };

export type StoreInput = {
  store: StoreRef;
  gross: number;
  orders: number;
  ordersCmp: number;
  /** Clientes identificados do período e quantos já tinham comprado em qualquer loja nos 12 meses anteriores. */
  customers: number;
  recurring: number;
  recurringRevenue: number;
  returned: number;
  reasons: { reason: string | null; value: number }[];
  shortages: Shortage[];
  idle: Idle[];
};

/** Com menos vendas que isso, as médias da loja variam demais para virar conclusão. */
export const MIN_ORDERS = 30;
/** Diferença menor que 1% do faturamento da loja é ruído, não problema. */
const MIN_SHARE = 0.01;

export const ratio = (a: number, b: number) => (b > 0 ? a / b : 0);
const sum = <T,>(items: T[], pick: (item: T) => number) => items.reduce((total, item) => total + pick(item), 0);
const int = (n: number) => Math.round(n).toLocaleString("pt-BR");
const pieces = (n: number) => `${int(n)} ${Math.round(n) === 1 ? "peça" : "peças"}`;

const RETURN_STEP: Record<string, string> = {
  "Erro na emissão do pedido": "Conferir produto, grau, valor e pagamento com o cliente antes de emitir o pedido.",
  "Arrependimento do cliente": "Confirmar a escolha e o valor total antes de fechar e oferecer troca de modelo antes de aceitar a devolução.",
  "Defeito de fabricação": "Separar as peças com defeito por marca e cobrar o fornecedor; conferir a peça com o cliente na entrega.",
  "Cliente não se adaptou": "Refazer as medidas e o ajuste da armação na entrega e ligar para o cliente na primeira semana de uso.",
  "Erro do vendedor": "Revisar com cada vendedor os pedidos devolvidos e pedir a conferência de um colega antes de enviar.",
  "Erro na receita médica": "Conferir a receita com a clínica quando o grau mudar muito, antes de mandar fazer a lente.",
  "Erro da Unilentes": "Levar os casos à Unilentes e conferir a lente na chegada, antes de chamar o cliente.",
  "Falta de produto na Unilentes": "Confirmar a disponibilidade da lente com a Unilentes antes de fechar a venda.",
  "Erro na montagem local": "Conferir centralização e grau depois da montagem, antes da entrega.",
};
const returnSteps = (label: string | null) => {
  const own = label ? RETURN_STEP[label] : undefined;
  return [...(own ? [own] : []), "Registrar o motivo em toda devolução e revisar os casos da semana com a equipe."];
};
const TICKET_STEPS = ["Oferecer lente com tratamento em todo atendimento.", "Oferecer o segundo par: solar ou reserva.", "Acompanhar o ticket de cada vendedor toda semana."];
const VOLUME_STEPS = ["Retomar os orçamentos que não fecharam.", "Avisar a base da loja no WhatsApp com uma campanha."];
const RECURRING_STEPS = ["Fazer o pós-venda de toda compra e já combinar a próxima revisão dos óculos."];

export function topShortage(list: Shortage[]) {
  return [...list].sort((a, b) => b.value - a.value)[0] ?? null;
}

/** O que trazer de outras lojas e o que comprar, um passo para cada. */
export function shortageSteps(item: Pick<Shortage, "missing" | "transfer">): string[] {
  const buy = Math.max(0, item.missing - item.transfer);
  return [...(item.transfer > 0 ? [`Trazer ${pieces(item.transfer)} de lojas da mesma região que têm sobra.`] : []), ...(buy > 0 ? [`Comprar ${pieces(buy)}: não há sobra na região.`] : [])];
}

export function idleSteps(item: Pick<Idle, "pieces" | "elsewhere">): string[] {
  const rest = Math.max(0, item.pieces - item.elsewhere);
  return [...(item.elsewhere > 0 ? [`Mandar ${pieces(item.elsewhere)} para lojas da região onde o mesmo modelo vende.`] : []), ...(rest > 0 ? [`Colocar ${pieces(rest)} em promoção ou vitrine: o modelo não vendeu na região.`] : [])];
}

export function buildGaps(inputs: StoreInput[], days: number, cmpDays: number, profileOk: boolean): { refs: GapRefs; stores: StoreGaps[] } {
  const refs: GapRefs = {
    ticket: ratio(sum(inputs, (s) => s.gross), sum(inputs, (s) => s.orders)),
    returns: ratio(sum(inputs, (s) => s.returned), sum(inputs, (s) => s.gross)),
    recurring: profileOk ? ratio(sum(inputs, (s) => s.recurring), sum(inputs, (s) => s.customers)) : 0,
  };
  const month = 30 / days;

  const stores = inputs.map((s): StoreGaps => {
    const gaps: Gap[] = [];
    const add = (kind: GapKind, value: number, current: number, target: number, steps: string[], cause: string | null = null) => {
      if (value >= (kind === "falta" ? 1 : Math.max(1, s.gross * month * MIN_SHARE))) gaps.push({ kind, value, current, target, cause, steps });
    };
    const measurable = s.orders >= MIN_ORDERS;
    const perMonth = s.orders * month;
    const perMonthCmp = (s.ordersCmp / cmpDays) * 30;
    const reason = [...s.reasons].sort((a, b) => b.value - a.value).map((r) => ({ label: reasonLabel(r.reason), value: r.value })).find((r) => r.label !== NO_REASON) ?? null;
    if (measurable) {
      const ticket = ratio(s.gross, s.orders);
      add("ticket", (refs.ticket - ticket) * perMonth, ticket, refs.ticket, TICKET_STEPS);
      if (profileOk && s.recurring > 0) {
        const share = ratio(s.recurring, s.customers);
        const missing = (refs.recurring - share) * s.customers * month;
        const clients = Math.max(1, Math.round(missing));
        add("recorrencia", missing * (s.recurringRevenue / s.recurring), share, refs.recurring, [`Trazer de volta ${int(clients)} ${clients === 1 ? "cliente" : "clientes"} a mais por mês, com campanha para quem comprou há mais de 1 ano.`, ...RECURRING_STEPS]);
      }
      const rate = ratio(s.returned, s.gross);
      add("devolucao", (rate - refs.returns) * s.gross * month, rate, refs.returns, returnSteps(reason?.label ?? null), reason?.label ?? null);
    }
    if (s.ordersCmp >= MIN_ORDERS) add("volume", (perMonthCmp - perMonth) * (s.orders > 0 ? s.gross / s.orders : refs.ticket), perMonth, perMonthCmp, VOLUME_STEPS);
    const top = topShortage(s.shortages);
    if (top) {
      const item = { missing: sum(s.shortages, (x) => x.missing), transfer: sum(s.shortages, (x) => x.transfer) };
      add("falta", sum(s.shortages, (x) => x.value), item.missing, item.transfer, shortageSteps(item), top.brand);
    }
    gaps.sort((a, b) => b.value - a.value);
    const totals = { gross: s.gross, orders: s.orders, perMonth, perMonthCmp, customers: s.customers, recurring: s.recurring, returned: s.returned };
    return { ...s.store, measurable, reason, totals, gaps, shortages: s.shortages, idle: s.idle };
  });
  return { refs, stores };
}

export type NetworkGap = Gap & { stores: { store: StoreGaps; gap: Gap }[] };

/** Gap global (ou da região): soma o mesmo tipo de gap nas lojas afetadas, do maior para o menor. */
export function networkGaps(stores: StoreGaps[], refs: GapRefs): NetworkGap[] {
  const result: NetworkGap[] = [];
  for (const kind of Object.keys(GAP_AREA) as GapKind[]) {
    const list = stores.flatMap((store) => store.gaps.filter((g) => g.kind === kind).map((gap) => ({ store, gap }))).sort((a, b) => b.gap.value - a.gap.value);
    if (!list.length) continue;
    const total = (pick: (t: StoreTotals) => number) => sum(list, (x) => pick(x.store.totals));
    const detail: Record<GapKind, () => Omit<Gap, "kind" | "value">> = {
      ticket: () => ({ current: ratio(total((t) => t.gross), total((t) => t.orders)), target: refs.ticket, cause: null, steps: TICKET_STEPS }),
      volume: () => ({ current: total((t) => t.perMonth), target: total((t) => t.perMonthCmp), cause: null, steps: VOLUME_STEPS }),
      recorrencia: () => ({ current: ratio(total((t) => t.recurring), total((t) => t.customers)), target: refs.recurring, cause: null, steps: ["Criar uma campanha fixa no WhatsApp para quem comprou há mais de 1 ano e não voltou.", ...RECURRING_STEPS] }),
      devolucao: () => {
        const reasons = new Map<string, number>();
        for (const { store } of list) if (store.reason) reasons.set(store.reason.label, (reasons.get(store.reason.label) ?? 0) + store.reason.value);
        const cause = [...reasons].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
        return { current: ratio(total((t) => t.returned), total((t) => t.gross)), target: refs.returns, cause, steps: returnSteps(cause) };
      },
      falta: () => {
        const item = { missing: sum(list, (x) => x.gap.current), transfer: sum(list, (x) => x.gap.target) };
        return { current: item.missing, target: item.transfer, cause: networkShortages(stores)[0]?.brand ?? null, steps: shortageSteps(item) };
      },
    };
    result.push({ kind, value: sum(list, (x) => x.gap.value), ...detail[kind](), stores: list });
  }
  return result.sort((a, b) => b.value - a.value);
}

type Group = { brand: string; category: string; value: number };
function groupBy<T extends Group>(items: T[], merge: (into: T, item: T) => void): T[] {
  const map = new Map<string, T>();
  for (const item of items) {
    const key = `${item.brand}|${item.category}`;
    const prev = map.get(key);
    if (!prev) map.set(key, { ...item });
    else {
      prev.value += item.value;
      merge(prev, item);
    }
  }
  return [...map.values()].sort((a, b) => b.value - a.value);
}

/** Estoque global por marca e categoria: o que falta e o que está parado, do maior para o menor valor. */
export const networkShortages = (stores: StoreGaps[]) => groupBy(stores.flatMap((s) => s.shortages), (a, b) => { a.missing += b.missing; a.transfer += b.transfer; });
export const networkIdle = (stores: StoreGaps[]) => groupBy(stores.flatMap((s) => s.idle), (a, b) => { a.pieces += b.pieces; a.elsewhere += b.elsewhere; });

export type StockGroup = { store: number; region: string; brand: string; category: string; stock: number; sold: number; revenue: number };
/** Cobertura que a loja de origem mantém antes de ceder peça (dias). */
const KEEP_DAYS = 60;

/**
 * Falta para os próximos 30 dias por loja × marca × categoria (só o que vendeu 2 ou mais peças no período). As sobras
 * da região são divididas começando pela falta de maior valor: a mesma peça nunca é prometida a duas lojas.
 */
export function shortagesOf(groups: StockGroup[], days: number): Map<number, Shortage[]> {
  const spare = new Map<string, number>();
  const needs: { store: number; pool: string; item: Shortage }[] = [];
  for (const g of groups) {
    const pool = `${g.region}|${g.brand}|${g.category}`;
    const perDay = g.sold / days;
    spare.set(pool, (spare.get(pool) ?? 0) + Math.max(0, Math.floor(g.stock - perDay * KEEP_DAYS)));
    const missing = g.sold >= 2 ? Math.ceil(perDay * 30 - Math.max(0, g.stock)) : 0;
    if (missing > 0) needs.push({ store: g.store, pool, item: { brand: g.brand, category: g.category, missing, value: missing * (g.revenue / g.sold), transfer: 0 } });
  }
  needs.sort((a, b) => b.item.value - a.item.value);
  const result = new Map<number, Shortage[]>();
  for (const { store, pool, item } of needs) {
    item.transfer = Math.min(item.missing, spare.get(pool) ?? 0);
    spare.set(pool, (spare.get(pool) ?? 0) - item.transfer);
    const list = result.get(store);
    if (list) list.push(item);
    else result.set(store, [item]);
  }
  return result;
}
