import { dayKpis, type LiveEvent, type LiveSnapshot } from "@/lib/sales-live/feed";
import type { YearSnapshot } from "@/lib/sales-live/year";

/**
 * Recorte do faturamento web pelas lojas do gerente. `stores = null` significa sem recorte (admin, "Visão geral"
 * ou vendedor — comportamento de sempre, nada muda). Uma lista de códigos restringe tudo (pedidos, devoluções,
 * lojas e KPIs) às lojas vinculadas ao usuário, para que um gerente nunca veja o faturamento de outra loja.
 */

/** Código de loja do VMSet (texto, com ou sem zeros à esquerda) como número, para comparar com as lojas do gerente. */
const storeNum = (code: string | null | undefined): number | null => {
  const digits = String(code ?? "").trim().replace(/\D/g, "");
  if (!digits) return null;
  const value = Number(digits);
  return Number.isFinite(value) ? value : null;
};

const allowFn = (stores: number[]) => {
  const allow = new Set(stores);
  return (code: string | null | undefined) => {
    const value = storeNum(code);
    return value !== null && allow.has(value);
  };
};

/** Retrato do dia/período recortado às lojas permitidas (KPIs recalculados só com o que sobrou). */
export function scopeSnapshot(snapshot: LiveSnapshot, stores: number[] | null): LiveSnapshot {
  if (stores === null) return snapshot;
  const ok = allowFn(stores);
  const orders = snapshot.orders.filter((order) => ok(order.store));
  const returns = snapshot.returns.filter((item) => ok(item.store));
  return { ...snapshot, orders, returns, kpis: dayKpis(orders, returns), stores: snapshot.stores.filter((store) => ok(store.store)) };
}

/** Evento "orders" do canal ao vivo recortado: só os pedidos/devoluções/lojas permitidos vão para o gerente. */
export function scopeOrdersEvent(event: Extract<LiveEvent, { type: "orders" }>, stores: number[] | null): Extract<LiveEvent, { type: "orders" }> {
  if (stores === null) return event;
  const ok = allowFn(stores);
  const orders = event.orders.filter((order) => ok(order.store));
  const returns = event.returns.filter((item) => ok(item.store));
  return { ...event, orders, returns, kpis: dayKpis(orders, returns), stores: event.stores.filter((store) => ok(store.store)) };
}

/** Visão "Este ano" recortada: lojas, células de cada mês e vendedores só das lojas permitidas. */
export function scopeYear(snapshot: YearSnapshot, stores: number[] | null): YearSnapshot {
  if (stores === null) return snapshot;
  const ok = allowFn(stores);
  return {
    ...snapshot,
    stores: snapshot.stores.filter((store) => ok(store.store)),
    months: snapshot.months.map((month) => ({
      month: month.month,
      current: month.current.filter((cell) => ok(cell.store)),
      last: month.last.filter((cell) => ok(cell.store)),
      lastFull: month.lastFull.filter((cell) => ok(cell.store)),
    })),
    sellers: snapshot.sellers.filter((cell) => ok(cell.store)),
  };
}
