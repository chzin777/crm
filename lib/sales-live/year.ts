/**
 * Visão "Este ano" do /vendas/ao-vivo (puro): o ano inteiro não cabe no navegador pedido a pedido (mais de 100 mil
 * itens), então cada mês chega somado por loja e vendedor. Mesma regra do resto da tela: vendas − devoluções.
 */
import type { LeaderItem } from "@/lib/sales-live/leaderboard";
import { shiftDay, type LiveOrder, type LiveSnapshot, type SaleSource, type StoreReturn } from "@/lib/sales-live/feed";
import { formatPct, fullMonthLastYear, shiftYear, yoyChange } from "@/lib/sales-live/yoy";

export type StoreInfo = LiveSnapshot["stores"][number];
/** Parte da célula que veio do WhatsApp / CRM e, dentro dela, das campanhas. */
type SourceTotals = Record<SaleSource, { amount: number; orders: number }>;
type StoreCell = { store: string; sales: number; returns: number; orders: number; sources: SourceTotals };
type SellerCell = { store: string; seller: string; amount: number; orders: number; sources: SourceTotals };
export type MonthSales = { stores: StoreInfo[]; cells: StoreCell[]; sellers: SellerCell[] };
/** last: os mesmos dias do ano passado (no mês atual, até a mesma data e hora); lastFull: o mês cheio. */
export type YearMonth = { month: number; current: StoreCell[]; last: StoreCell[]; lastFull: StoreCell[] };
export type YearSnapshot = { year: number; today: string; cutoff: string; updatedAt: string; stores: StoreInfo[]; months: YearMonth[]; sellers: SellerCell[] };
/** Enquanto o histórico é somado pela primeira vez, só o andamento; com tudo pronto, o retrato. */
export type YearResponse = { ready: number; total: number; snapshot: YearSnapshot | null };

const money2 = (value: number) => Math.round(value * 100) / 100;
const MONTH_LABELS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

const noSources = (): SourceTotals => ({ crm: { amount: 0, orders: 0 }, campaign: { amount: 0, orders: 0 } });
const addSources = (target: SourceTotals, from: SourceTotals) => {
  for (const source of ["crm", "campaign"] as const) {
    target[source].amount = money2(target[source].amount + from[source].amount);
    target[source].orders += from[source].orders;
  }
};
const orderSources = (order: LiveOrder): SourceTotals => {
  const part = (match: boolean) => ({ amount: match ? order.amount : 0, orders: match ? 1 : 0 });
  return { crm: part(order.fromCrm), campaign: part(!!order.campaign) };
};

/** Retrato só com as vendas da origem escolhida (sem devoluções, que não trazem a origem). */
function sourceYear(snapshot: YearSnapshot, source: SaleSource | null): YearSnapshot {
  if (!source) return snapshot;
  const pick = (cells: StoreCell[]) => cells.map((cell) => ({ ...cell, sales: cell.sources[source].amount, orders: cell.sources[source].orders, returns: 0 }));
  return {
    ...snapshot,
    months: snapshot.months.map((month) => ({ month: month.month, current: pick(month.current), last: pick(month.last), lastFull: pick(month.lastFull) })),
    sellers: snapshot.sellers.map((cell) => ({ ...cell, ...cell.sources[source] })),
  };
}

/** Pedidos e devoluções de um mês somados por loja e por vendedor. */
export function aggregateMonth(input: { orders: LiveOrder[]; returns: StoreReturn[]; stores: StoreInfo[] }): MonthSales {
  const cells = new Map<string, StoreCell>();
  const sellers = new Map<string, SellerCell>();
  const cellOf = (store: string) => {
    let cell = cells.get(store);
    if (!cell) cells.set(store, (cell = { store, sales: 0, returns: 0, orders: 0, sources: noSources() }));
    return cell;
  };
  for (const order of input.orders) {
    const cell = cellOf(order.store);
    cell.sales = money2(cell.sales + order.amount);
    cell.orders += 1;
    const sources = orderSources(order);
    addSources(cell.sources, sources);
    if (!order.seller) continue;
    const key = `${order.store}|${order.seller}`;
    const seller = sellers.get(key) ?? { store: order.store, seller: order.seller, amount: 0, orders: 0, sources: noSources() };
    seller.amount = money2(seller.amount + order.amount);
    seller.orders += 1;
    addSources(seller.sources, sources);
    sellers.set(key, seller);
  }
  for (const item of input.returns) {
    const cell = cellOf(item.store);
    cell.returns = money2(cell.returns + item.amount);
  }
  return { stores: input.stores, cells: [...cells.values()], sellers: [...sellers.values()] };
}

export type MonthRange = { from: string; to: string };
/** Meses a somar: os fechados deste ano, os 12 do ano passado, o mês atual até hoje e os mesmos dias do ano passado. */
export function yearPlan(today: string) {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const start = (value: number) => `${year}-${String(value).padStart(2, "0")}-01`;
  return {
    year,
    month,
    closed: Array.from({ length: month - 1 }, (_, index): MonthRange => ({ from: start(index + 1), to: shiftDay(start(index + 2), -1) })),
    lastYear: Array.from({ length: 12 }, (_, index): MonthRange => fullMonthLastYear(start(index + 1))),
    current: { from: start(month), to: today } as MonthRange,
    lastPartial: { from: shiftYear(start(month)), to: shiftYear(today) } as MonthRange,
  };
}

/** Junta os meses somados no retrato do ano. */
export function buildYear(input: { today: string; cutoff: string; updatedAt: string; closed: MonthSales[]; lastYear: MonthSales[]; current: MonthSales; lastPartial: MonthSales }): YearSnapshot {
  const thisYear = [...input.closed, input.current];
  const sellers = new Map<string, SellerCell>();
  for (const cell of thisYear.flatMap((month) => month.sellers)) {
    const key = `${cell.store}|${cell.seller}`;
    const entry = sellers.get(key) ?? { ...cell, amount: 0, orders: 0, sources: noSources() };
    entry.amount = money2(entry.amount + cell.amount);
    entry.orders += cell.orders;
    addSources(entry.sources, cell.sources);
    sellers.set(key, entry);
  }
  return {
    year: Number(input.today.slice(0, 4)), today: input.today, cutoff: input.cutoff, updatedAt: input.updatedAt,
    // O cadastro mais recente vale (nome e UF da loja podem ter mudado no ano).
    stores: [...new Map([...input.lastYear, ...thisYear].flatMap((month) => month.stores).map((store) => [store.store, store])).values()],
    months: input.lastYear.map((last, index) => ({
      month: index + 1,
      current: thisYear[index]?.cells ?? [],
      last: index < input.closed.length ? last.cells : index === input.closed.length ? input.lastPartial.cells : [],
      lastFull: last.cells,
    })),
    sellers: [...sellers.values()],
  };
}

const total = (cells: StoreCell[], codes: Set<string> | null) => {
  const picked = codes ? cells.filter((cell) => codes.has(cell.store)) : cells;
  const sales = picked.reduce((sum, cell) => sum + cell.sales, 0);
  const returns = picked.reduce((sum, cell) => sum + cell.returns, 0);
  return { revenue: money2(sales - returns), sales: money2(sales), returns: money2(returns), orders: picked.reduce((sum, cell) => sum + cell.orders, 0) };
};

export type YearPoint = { month: number; label: string; status: "closed" | "current" | "future"; revenue: number; orders: number; lastYear: number; lastFull: number };

/** Números da tela no recorte de lojas (nenhuma = todas) e origem (null = todas): total, mês a mês, lojas e vendedores. */
export function summarizeYear(full: YearSnapshot, stores: string[], source: SaleSource | null = null) {
  const snapshot = sourceYear(full, source);
  const codes = stores.length ? new Set(stores) : null;
  const currentMonth = Number(snapshot.today.slice(5, 7));
  const current = total(snapshot.months.flatMap((month) => month.current), codes);
  const last = total(snapshot.months.flatMap((month) => month.last), codes);
  const points = snapshot.months.map((month): YearPoint => {
    const now = total(month.current, codes);
    return {
      month: month.month, label: MONTH_LABELS[month.month - 1], status: month.month < currentMonth ? "closed" : month.month === currentMonth ? "current" : "future",
      revenue: now.revenue, orders: now.orders, lastYear: total(month.last, codes).revenue, lastFull: total(month.lastFull, codes).revenue,
    };
  });
  const inScope = (store: string) => !codes || codes.has(store);
  return {
    ...current,
    ticket: current.orders ? money2(current.sales / current.orders) : 0,
    last: { ...last, ticket: last.orders ? money2(last.sales / last.orders) : 0 },
    lastFull: money2(points.reduce((sum, point) => sum + point.lastFull, 0)),
    points,
    sellers: snapshot.sellers.filter((cell) => inScope(cell.store)),
  };
}

/** Lojas do ano com faturamento líquido, pedidos, o mesmo período do ano passado e o ano passado cheio (inclui lojas encerradas). */
export function yearStores(full: YearSnapshot, source: SaleSource | null = null) {
  const snapshot = sourceYear(full, source);
  const sum = (pick: (month: YearMonth) => StoreCell[]) => {
    const byStore = new Map<string, { amount: number; orders: number }>();
    for (const cell of snapshot.months.flatMap(pick)) {
      const entry = byStore.get(cell.store) ?? { amount: 0, orders: 0 };
      entry.amount = money2(entry.amount + cell.sales - cell.returns);
      entry.orders += cell.orders;
      byStore.set(cell.store, entry);
    }
    return byStore;
  };
  const now = sum((month) => month.current);
  const last = sum((month) => month.last);
  const lastFull = sum((month) => month.lastFull);
  return snapshot.stores
    .map((store) => ({ ...store, ...(now.get(store.store) ?? { amount: 0, orders: 0 }), lastYear: last.get(store.store)?.amount ?? 0, lastFull: lastFull.get(store.store)?.amount ?? 0 }))
    .sort((a, b) => b.amount - a.amount || b.orders - a.orders || b.lastFull - a.lastFull);
}

/** "+12,5%", "Novo" (sem venda no ano passado) ou "—". */
export function changeLabel(current: number, previous: number) {
  const change = yoyChange(current, previous);
  return change.pct !== null ? formatPct(change.pct) : change.direction === "new" ? "Novo" : "—";
}

const plural = (count: number, one: string, many: string) => `${count.toLocaleString("pt-BR")} ${count === 1 ? one : many}`;

export const yearStoreLeaders = (stores: ReturnType<typeof yearStores>, year: number): LeaderItem[] =>
  stores.map((store) => ({
    key: store.store,
    name: store.storeLabel,
    // Loja que fechou: sem pedido neste ano, mostra quanto vendeu no ano passado (já somado no total do ano passado).
    subtitle: store.orders === 0 && store.lastFull > 0
      ? `Sem vendas em ${year} · vendeu ${store.lastFull.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })} em ${year - 1}`
      : `${plural(store.orders, "pedido", "pedidos")} · ${changeLabel(store.amount, store.lastYear)} vs. ${year - 1}`,
    amount: store.amount, orders: store.orders, search: store.search, keep: store.lastFull > 0,
  }));

export function yearSellerLeaders(sellers: SellerCell[], stores: StoreInfo[]): LeaderItem[] {
  const labels = new Map(stores.map((store) => [store.store, store.storeLabel]));
  return sellers.map((cell) => {
    const storeLabel = labels.get(cell.store) ?? `Loja ${cell.store}`;
    return { key: `${cell.store}|${cell.seller}`, name: cell.seller, subtitle: `${storeLabel} · ${plural(cell.orders, "venda", "vendas")}`, amount: cell.amount, orders: cell.orders, search: storeLabel };
  });
}
