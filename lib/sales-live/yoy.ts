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

/** Mesmo dia da semana do ano passado, o mais próximo da mesma data (−52 semanas = −364 dias: segunda com segunda). */
export const sameWeekdayLastYear = (day: string) => shiftDay(day, -364);

const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
/** "Seg", "Dom"... do dia AAAA-MM-DD. */
export const weekdayOf = (day: string) => WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()];

/**
 * Intervalo equivalente do ano passado:
 * Hoje = mesmo dia da semana mais próximo da data (−364 dias; nunca segunda contra domingo);
 * Esta semana = mesma semana do calendário (−52 semanas, mesmo dia da semana);
 * Este mês e Personalizado = início e fim deslocados em −1 ano.
 */
export function yoyRange(preset: PeriodPreset, range: { from: string; to: string }) {
  if (preset === "today" || preset === "week") return { from: sameWeekdayLastYear(range.from), to: sameWeekdayLastYear(range.to) };
  return { from: shiftYear(range.from), to: shiftYear(range.to) };
}

const br = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

/** Rótulo curto do comparativo; `cutoff` (HH:MM) quando o período termina hoje (compara até a mesma hora). */
export function yoyLabel(preset: PeriodPreset, last: { from: string; to: string }, cutoff: string | null) {
  const until = cutoff ? ` até ${cutoff}` : "";
  if (preset === "today") return `vs. ${weekdayOf(last.from)}, ${br(last.from)}${until}`;
  if (preset === "week") return `vs. mesma semana/${last.from.slice(0, 4)} (${weekdayOf(last.from)} ${br(last.from).slice(0, 5)} a ${weekdayOf(last.to)} ${br(last.to).slice(0, 5)}${until})`;
  if (preset === "month") return `vs. ${last.from.slice(5, 7)}/${last.from.slice(0, 4)}${last.to.slice(8, 10) !== lastDayOfMonth(last.to) ? ` (até dia ${Number(last.to.slice(8, 10))}${until})` : ""}`;
  return `vs. ${br(last.from)} a ${br(last.to)}${until}`;
}

const lastDayOfMonth = (day: string) => {
  const [y, m] = day.split("-").map(Number);
  return String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0");
};

/** Hora HH:MM de Brasília de um instante ISO. */
export const clockOf = (at: string) => new Date(new Date(at).getTime() - 3 * 3_600_000).toISOString().slice(11, 16);

/** Hora real do pedido (HH:MM) ou null quando o VMSet não registrou (hora zerada, "--:--"). */
function realClockOf(order: { at: string; time?: string }) {
  // O instante `at` já é a hora certa (emissão da nota no pedido de outro dia); "--:--" = sem hora real (00:00 de preenchimento).
  if (order.time !== undefined && !/^\d{2}:\d{2}$/.test(order.time)) return null;
  return clockOf(order.at);
}

/**
 * Período que termina hoje: no último dia do ano passado só entram pedidos até a mesma hora de agora
 * (comparação justa com o dia ainda em andamento). A hora é a de Brasília (UTC−3, sem horário de verão desde 2019).
 * Pedido sem hora registrada (00:00 de preenchimento) nunca é cortado: fica, como no total de hoje.
 */
export function ordersUntil<T extends { at: string; day?: string; time?: string }>(orders: T[], lastDay: string, cutoff: string | null) {
  if (!cutoff) return orders;
  return orders.filter((order) => {
    if ((order.day ?? dayOfAt(order.at)) !== lastDay) return true;
    const clock = realClockOf(order);
    return clock === null || clock <= cutoff;
  });
}

const dayOfAt = (at: string) => new Date(new Date(at).getTime() - 3 * 3_600_000).toISOString().slice(0, 10);

/** Diferença relevante entre o recorte "até HH:MM" e o dia inteiro do ano passado (≥ 1% ou R$ 1): mostra no detalhe. */
export function cutoffGap(partial: number, full: number) {
  const gap = Math.round((full - partial) * 100) / 100;
  return gap >= 1 && (partial <= 0 || gap / partial >= 0.01) ? gap : 0;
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
