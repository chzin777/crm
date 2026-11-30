import { shiftDay, type LiveOrder, type PeriodPreset } from "@/lib/sales-live/feed";

/**
 * Comparativo com o mesmo período do ano passado (YoY) do /vendas/ao-vivo.
 *
 * - Hoje: mesmo dia do ano passado, só até a mesma hora de agora (recorte justo com o dia em andamento).
 * - Esta semana: mesma semana do calendário, 52 semanas antes (364 dias), para cair no mesmo dia da semana.
 * - Este mês: mesmo mês do ano passado, do dia 1 até o mesmo dia de hoje.
 * - Personalizado: início e fim deslocados em -1 ano.
 */

/** Mesma data um ano antes; 29/02 vira 28/02. */
export function minusOneYear(day: string) {
  const year = Number(day.slice(0, 4)) - 1;
  const month = day.slice(5, 7);
  let date = day.slice(8, 10);
  if (month === "02" && date === "29") date = "28";
  return `${year}-${month}-${date}`;
}

export function lastYearRange(preset: PeriodPreset, range: { from: string; to: string }): { from: string; to: string } {
  if (preset === "week") return { from: shiftDay(range.from, -364), to: shiftDay(range.to, -364) };
  return { from: minusOneYear(range.from), to: minusOneYear(range.to) };
}

const br = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

/** Rótulo curto do que está sendo comparado. */
export function lastYearLabel(preset: PeriodPreset, ly: { from: string; to: string }, cutoff?: string | null) {
  if (preset === "today") return `vs. ${br(ly.from)}${cutoff ? ` até ${cutoff}` : ""}`;
  if (preset === "week") return `vs. mesma semana/${ly.from.slice(0, 4)}`;
  if (preset === "month") return `vs. ${ly.from.slice(5, 7)}/${ly.from.slice(0, 4)}`;
  return `vs. ${br(ly.from)}–${br(ly.to)}`;
}

/** Hoje: pedidos do ano passado só até a hora atual (HH:MM). Pedido sem hora fica de fora. */
export function ordersUntil<T extends Pick<LiveOrder, "time">>(orders: T[], cutoff: string) {
  return orders.filter((order) => Boolean(order.time) && order.time.slice(0, 5) <= cutoff);
}

export type YoyDelta =
  | { kind: "up" | "down"; pct: number; text: string }
  | { kind: "new"; pct: null; text: string }
  | { kind: "none"; pct: null; text: string };

/** Variação sobre o ano passado: verde para cima quando atual ≥ ano passado, vermelha para baixo quando menor. */
export function yoyDelta(current: number, lastYear: number): YoyDelta {
  if (!Number.isFinite(current) || !Number.isFinite(lastYear) || lastYear <= 0) {
    return current > 0 ? { kind: "new", pct: null, text: "Novo" } : { kind: "none", pct: null, text: "—" };
  }
  const pct = ((current - lastYear) / lastYear) * 100;
  const abs = Math.abs(pct).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return pct >= 0 ? { kind: "up", pct, text: `+${abs}%` } : { kind: "down", pct, text: `-${abs}%` };
}
