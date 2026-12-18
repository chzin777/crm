/**
 * Gaps das lojas (puro, sem banco): quanto cada loja deixa na mesa por mês em relação a uma referência da própria rede,
 * e o que fazer. Valores em R$ por 30 dias, sempre estimativa. Os gaps se sobrepõem em parte: nunca são somados entre si.
 */
import type { DataStatus, StoreRef } from "@/lib/inteligencia/types";
import { NO_REASON, reasonLabel } from "@/lib/inteligencia/return-reasons";

export type GapKind = "ticket" | "volume" | "recorrencia" | "devolucao" | "falta";
export type GapArea = "venda" | "relacionamento" | "devolucao" | "estoque";
export const GAP_AREA: Record<GapKind, GapArea> = { ticket: "venda", volume: "venda", recorrencia: "relacionamento", devolucao: "devolucao", falta: "estoque" };
export const GAP_TITLE: Record<GapKind, string> = {
  ticket: "Ticket médio abaixo da rede",
  volume: "Menos vendas que antes",
  recorrencia: "Poucos clientes voltando",
  devolucao: "Devoluções acima da rede",
  falta: "Falta de produto que vende",
};

/** value: R$ por mês; why: o número que mostra o problema; steps: como resolver. */
export type Gap = { kind: GapKind; value: number; why: string; steps: string[] };
/** Marca/categoria sem peças para os próximos 30 dias no ritmo atual. transfer: peças que sobram em lojas da mesma região. */
export type Shortage = { brand: string; category: string; missing: number; value: number; transfer: number };
/** Peças sem venda na loja em 90 dias, a preço de venda. elsewhere: peças de modelos que vendem em outra loja da região. */
export type Idle = { brand: string; category: string; pieces: number; value: number; elsewhere: number };
export type StoreGaps = StoreRef & { measurable: boolean; reason: { label: string; value: number } | null; gaps: Gap[]; shortages: Shortage[]; idle: Idle[] };
export type GapReport = { from: string; to: string; cmpFrom: string; cmpTo: string; data: DataStatus; profileOk: boolean; ticketRef: number; returnRef: number; recurringRef: number; stores: StoreGaps[] };

export type StoreInput = {
  store: StoreRef;
  gross: number;
  orders: number;
  ordersCmp: number;
  /** Clientes identificados do período e quantos já tinham comprado na rede nos 12 meses anteriores. */
  customers: number;
  recurring: number;
  recurringRevenue: number;
  returned: number;
  reasons: { reason: string | null; value: number }[];
  shortages: Shortage[];
  idle: Idle[];
};

/** Com menos vendas que isso, médias da loja variam demais para virar referência ou conclusão. */
export const MIN_ORDERS = 30;

export function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const pct = (n: number) => `${(n * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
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
const returnStep = (label: string | undefined) => (label && RETURN_STEP[label]) || "Registrar o motivo em toda devolução e revisar os casos da semana com a equipe.";

export function topShortage(list: Shortage[]) {
  return [...list].sort((a, b) => b.value - a.value)[0] ?? null;
}

/** "Trazer 8 peças de lojas da região e comprar 4." */
export function shortageStep(item: Pick<Shortage, "missing" | "transfer">) {
  const buy = Math.max(0, item.missing - item.transfer);
  if (item.transfer <= 0) return `Comprar ${pieces(buy)}: nenhuma loja da região tem sobra.`;
  return buy > 0 ? `Trazer ${pieces(item.transfer)} de lojas da região que têm sobra e comprar ${pieces(buy)}.` : `Trazer ${pieces(item.transfer)} de lojas da região que têm sobra, sem precisar comprar.`;
}

export function idleStep(item: Pick<Idle, "pieces" | "elsewhere">) {
  const rest = Math.max(0, item.pieces - item.elsewhere);
  const move = item.elsewhere > 0 ? `Mandar ${pieces(item.elsewhere)} para lojas da região onde o mesmo modelo vende` : "";
  if (!rest) return `${move}.`;
  return move ? `${move} e colocar ${pieces(rest)} em promoção ou vitrine.` : `Colocar ${pieces(rest)} em promoção ou vitrine: o modelo não vendeu em nenhuma loja da região.`;
}

export function buildGaps(inputs: StoreInput[], days: number, cmpDays: number, profileOk: boolean) {
  const base = inputs.filter((s) => s.orders >= MIN_ORDERS);
  const ticketOf = (s: StoreInput) => s.gross / s.orders;
  const ticketRef = median(base.map(ticketOf));
  const returnRef = median(base.map((s) => (s.gross > 0 ? s.returned / s.gross : 0)));
  const recurringRef = profileOk ? median(base.filter((s) => s.customers > 0).map((s) => s.recurring / s.customers)) : 0;
  const best = [...base].sort((a, b) => ticketOf(b) - ticketOf(a))[0];
  const month = 30 / days;

  const stores: StoreGaps[] = inputs.map((s) => {
    const gaps: Gap[] = [];
    const add = (kind: GapKind, value: number, why: string, steps: string[]) => {
      if (value >= 1) gaps.push({ kind, value, why, steps });
    };
    const measurable = s.orders >= MIN_ORDERS;
    const reasons = [...s.reasons].sort((a, b) => b.value - a.value).map((r) => ({ label: reasonLabel(r.reason), value: r.value }));
    const mainReason = reasons.find((r) => r.label !== NO_REASON) ?? null;
    if (measurable) {
      const ticket = ticketOf(s);
      add("ticket", (ticketRef - ticket) * s.orders * month, `Cada venda sai em média por ${brl(ticket)}; metade das lojas da rede passa de ${brl(ticketRef)}.`, [
        "Oferecer em todo atendimento a lente com tratamento e o segundo par (solar ou reserva).",
        best && best.store.code !== s.store.code ? `Copiar a abordagem da ${best.store.label}, que tem o maior ticket da rede (${brl(ticketOf(best))}).` : "Acompanhar o ticket de cada vendedor toda semana.",
      ]);
      if (profileOk && s.customers > 0) {
        const share = s.recurring / s.customers;
        const missing = (recurringRef - share) * s.customers * month;
        add("recorrencia", s.recurring > 0 ? missing * (s.recurringRevenue / s.recurring) : 0, `${pct(share)} dos clientes já tinham comprado no último ano; na rede o normal é ${pct(recurringRef)}.`, [
          `Trazer de volta cerca de ${int(Math.max(1, missing))} clientes a mais por mês com campanha no WhatsApp para quem comprou há mais de 1 ano.`,
          "Fazer o pós-venda de toda compra e já combinar a próxima revisão dos óculos.",
        ]);
      }
      const rate = s.gross > 0 ? s.returned / s.gross : 0;
      add("devolucao", (rate - returnRef) * s.gross * month, `${pct(rate)} das vendas voltaram; na rede o normal é ${pct(returnRef)}.${mainReason ? ` Motivo que mais pesa: ${mainReason.label.toLowerCase()}.` : ""}`, [returnStep(mainReason?.label)]);
    }
    if (measurable || s.ordersCmp >= MIN_ORDERS) {
      const lost = s.ordersCmp >= MIN_ORDERS ? (s.ordersCmp / cmpDays - s.orders / days) * 30 : 0;
      const ticket = s.orders > 0 ? s.gross / s.orders : ticketRef;
      add("volume", lost * ticket, `A loja faz cerca de ${int(lost)} vendas a menos por mês que no período de comparação.`, [
        "Retomar os orçamentos que não fecharam e avisar a base da loja no WhatsApp.",
        "Abrir a loja em \"Por que aconteceu\" para ver quais marcas e categorias puxaram a queda.",
      ]);
    }
    const top = topShortage(s.shortages);
    if (top) {
      const missing = s.shortages.reduce((sum, x) => sum + x.missing, 0);
      const transfer = s.shortages.reduce((sum, x) => sum + x.transfer, 0);
      add("falta", s.shortages.reduce((sum, x) => sum + x.value, 0), `Faltam ${pieces(missing)} para os próximos 30 dias no ritmo atual; a mais urgente é ${top.brand}.`, [shortageStep({ missing, transfer }), "Ver a lista por modelo em \"Comprar e remanejar\"."]);
    }
    gaps.sort((a, b) => b.value - a.value);
    return { ...s.store, measurable, reason: mainReason, gaps, shortages: s.shortages, idle: s.idle };
  });
  return { stores, ticketRef, returnRef, recurringRef };
}

export type NetworkGap = { kind: GapKind; value: number; why: string; steps: string[]; stores: { code: number; label: string; value: number }[] };

/** Gap de toda a rede (ou da região): soma o mesmo tipo de gap nas lojas, do maior para o menor. */
export function networkGaps(stores: StoreGaps[], refs: Pick<GapReport, "ticketRef" | "returnRef" | "recurringRef">): NetworkGap[] {
  const result: NetworkGap[] = [];
  for (const kind of Object.keys(GAP_AREA) as GapKind[]) {
    const list = stores.flatMap((s) => s.gaps.filter((g) => g.kind === kind).map((g) => ({ code: s.code, label: s.label, value: g.value }))).sort((a, b) => b.value - a.value);
    if (!list.length) continue;
    const count = `${list.length} de ${stores.length} lojas`;
    const first = `Começar por ${list.slice(0, 3).map((s) => s.label).join(", ")}: ${list.length > 3 ? "são as que mais pesam" : "concentram o gap"}.`;
    const text: Record<GapKind, () => { why: string; steps: string[] }> = {
      ticket: () => ({ why: `${count} vendem com ticket abaixo de ${brl(refs.ticketRef)}, o meio da rede.`, steps: [first, "Padronizar a oferta de lente com tratamento e segundo par e acompanhar o ticket por vendedor."] }),
      volume: () => ({ why: `${count} estão vendendo menos vezes que no período de comparação.`, steps: [first, "Disparar campanha para a base dessas lojas e retomar os orçamentos abertos."] }),
      recorrencia: () => ({ why: `${count} têm menos clientes voltando que o normal da rede (${pct(refs.recurringRef)}).`, steps: [first, "Criar uma campanha fixa no WhatsApp para quem comprou há mais de 1 ano e não voltou."] }),
      devolucao: () => {
        const reasons = new Map<string, number>();
        for (const s of stores) if (s.reason && s.gaps.some((g) => g.kind === "devolucao")) reasons.set(s.reason.label, (reasons.get(s.reason.label) ?? 0) + s.reason.value);
        const main = [...reasons].sort((a, b) => b[1] - a[1])[0]?.[0];
        return { why: `${count} devolvem mais que o normal da rede (${pct(refs.returnRef)}).${main ? ` Motivo que mais pesa nelas: ${main.toLowerCase()}.` : ""}`, steps: [first, returnStep(main)] };
      },
      falta: () => {
        const all = stores.flatMap((s) => s.shortages);
        const missing = all.reduce((sum, x) => sum + x.missing, 0);
        return { why: `${count} não têm peças para os próximos 30 dias em alguma marca que vende (faltam ${pieces(missing)}).`, steps: [shortageStep({ missing, transfer: all.reduce((sum, x) => sum + x.transfer, 0) }), first] };
      },
    };
    result.push({ kind, value: list.reduce((sum, s) => sum + s.value, 0), ...text[kind](), stores: list });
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

/** Estoque da rede por marca e categoria: o que falta e o que está parado, do maior para o menor valor. */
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
