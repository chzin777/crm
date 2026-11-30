/**
 * Comparativo com o mesmo período do ano passado (YoY) no /vendas/ao-vivo. Puro (sem banco): testado em
 * tests/sales-live-yoy.test.ts. Dias de Brasília (AAAA-MM-DD); a hora do pedido vem do instante `at` (UTC−3).
 */
import { shiftDay, type PeriodPreset } from "@/lib/sales-live/feed";

/** Mesmo dia/mês do ano anterior; 29/02 vira 28/02. */
export function shiftYear(day: string, years = -1) {
  const [y, m, d] = day.split("-").map(Number);
  const year = y + years;
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return `${year}-${String(m).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/**
 * Intervalo equivalente do ano passado:
 * Hoje = mesmo dia/mês; Esta semana = mesma semana do calendário (−52 semanas, mesmo dia da semana);
 * Este mês e Personalizado = início e fim deslocados em −1 ano.
 */
export function yoyRange(preset: PeriodPreset, range: { from: string; to: string }) {
  if (preset === "week") return { from: shiftDay(range.from, -364), to: shiftDay(range.to, -364) };
  return { from: shiftYear(range.from), to: shiftYear(range.to) };
}

const br = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

/** Rótulo curto do comparativo; `cutoff` (HH:MM) quando o período termina hoje (compara até a mesma hora). */
export function yoyLabel(preset: PeriodPreset, last: { from: string; to: string }, cutoff: string | null) {
  const until = cutoff ? ` até ${cutoff}` : "";
  if (preset === "today") return `vs. ${br(last.from)}${until}`;
  if (preset === "week") return `vs. mesma semana/${last.from.slice(0, 4)} (${br(last.from).slice(0, 5)} a ${br(last.to).slice(0, 5)}${until})`;
  if (preset === "month") return `vs. ${last.from.slice(5, 7)}/${last.from.slice(0, 4)}${last.to.slice(8, 10) !== lastDayOfMonth(last.to) ? ` (até dia ${Number(last.to.slice(8, 10))}${until})` : ""}`;
  return `vs. ${br(last.from)} a ${br(last.to)}${until}`;
}

const lastDayOfMonth = (day: string) => {
  const [y, m] = day.split("-").map(Number);
  return String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0");
};

/** Hora HH:MM de Brasília de um instante ISO. */
export const clockOf = (at: string) => new Date(new Date(at).getTime() - 3 * 3_600_000).toISOString().slice(11, 16);

/**
 * Período que termina hoje: no último dia do ano passado só entram pedidos até a mesma hora de agora
 * (comparação justa com o dia ainda em andamento). Pedido sem hora registrada fica (como no total de hoje).
 */
export function ordersUntil<T extends { at: string; day?: string }>(orders: T[], lastDay: string, cutoff: string | null) {
  if (!cutoff) return orders;
  return orders.filter((order) => (order.day ?? "") !== lastDay || clockOf(order.at) <= cutoff);
}

export type YoyChange = { pct: number | null; direction: "up" | "down" | "new" | "flat" };

/** Variação sobre o ano passado: base zero nunca vira NaN/Infinity ("Novo" quando só este ano vendeu). */
export function yoyChange(current: number, previous: number): YoyChange {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return { pct: null, direction: "flat" };
  if (previous <= 0) return { pct: null, direction: current > 0 ? "new" : "flat" };
  const pct = Math.round(((current - previous) / previous) * 1000) / 10;
  return { pct, direction: pct >= 0 ? "up" : "down" };
}

/** "+12,5%" / "−3,0%". */
export const formatPct = (pct: number) => `${pct >= 0 ? "+" : "−"}${Math.abs(pct).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
