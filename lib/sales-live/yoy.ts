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

const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const weekdayIndex = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
/** "Seg", "Dom"... do dia AAAA-MM-DD. */
export const weekdayOf = (day: string) => WEEKDAYS[weekdayIndex(day)];

/** Ocorrência do dia da semana no mês: dias 1–7 = 1ª, 8–14 = 2ª ... 29–31 = 5ª. */
export const weekdayOccurrence = (day: string) => Math.ceil(Number(day.slice(8, 10)) / 7);

/**
 * Mesmo dia da semana DENTRO DO MESMO MÊS do ano passado (nunca vaza para o mês vizinho):
 * a mesma ocorrência (ex.: 2ª segunda de novembro → 2ª segunda de novembro do ano anterior); se o mês do ano
 * anterior não tem essa ocorrência (5ª segunda num mês com só 4), vale a ÚLTIMA ocorrência daquele dia no mês.
 * Ex.: seg 30/11/2026 (5ª segunda) → seg 24/11/2025 (última segunda de nov/2025), e não 01/12/2025.
 */
export function sameWeekdayLastYear(day: string) {
  const [y, m] = day.split("-").map(Number);
  const year = y - 1;
  const firstWeekday = new Date(Date.UTC(year, m - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, m, 0)).getUTCDate();
  let date = 1 + ((weekdayIndex(day) - firstWeekday + 7) % 7) + (weekdayOccurrence(day) - 1) * 7;
  while (date > daysInMonth) date -= 7;
  return `${year}-${String(m).padStart(2, "0")}-${String(date).padStart(2, "0")}`;
}

export type YoyPair = { day: string; last: string };

/**
 * Dia a dia, qual dia do ano passado é comparado (card, tooltip e barras do gráfico usam o mesmo pareamento):
 * Hoje e Esta semana = mesmo dia da semana no mesmo mês (sameWeekdayLastYear; cada dia fica no próprio mês);
 * Este mês e Personalizado = mesma data (−1 ano; 29/02 → 28/02), que também nunca sai do mês.
 */
export function yoyPairs(preset: PeriodPreset, range: { from: string; to: string }): YoyPair[] {
  const pair = preset === "today" || preset === "week" ? sameWeekdayLastYear : (day: string) => shiftYear(day);
  const pairs: YoyPair[] = [];
  for (let day = range.from, guard = 0; day <= range.to && guard < 400; day = shiftDay(day, 1), guard += 1) pairs.push({ day, last: pair(day) });
  return pairs;
}

/** Intervalo a buscar no ano passado (do menor ao maior dia pareado) + os dias que realmente entram na comparação. */
export function yoyRange(preset: PeriodPreset, range: { from: string; to: string }) {
  const pairs = yoyPairs(preset, range);
  const lastDays = pairs.map((item) => item.last).sort();
  return { from: lastDays[0], to: lastDays[lastDays.length - 1], days: [...new Set(lastDays)], pairs, lastOfTo: pairs[pairs.length - 1].last };
}

/** Detalhe do tooltip: cada dia comparado com o seu par ("Seg 30/11/2026 ↔ Seg 24/11/2025"). */
export function yoyPairsDetail(pairs: YoyPair[], max = 10) {
  const line = (item: YoyPair) => `${weekdayOf(item.day)} ${br(item.day)} ↔ ${weekdayOf(item.last)} ${br(item.last)}`;
  const lines = pairs.slice(0, max).map(line);
  return pairs.length > max ? [...lines, `… e mais ${pairs.length - max} dia(s)`].join("\n") : lines.join("\n");
}

const br = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

/** Rótulo curto do comparativo; `cutoff` (HH:MM) quando o período termina hoje (compara até a mesma hora). */
export function yoyLabel(preset: PeriodPreset, last: { from: string; to: string }, cutoff: string | null) {
  const until = cutoff ? ` até ${cutoff}` : "";
  if (preset === "today") return `vs. ${weekdayOf(last.from)}, ${br(last.from)}${until}`;
  if (preset === "week" && last.from === last.to) return `vs. ${weekdayOf(last.from)}, ${br(last.from)}${until}`;
  if (preset === "week") return `vs. mesmos dias/${last.from.slice(0, 4)} (${weekdayOf(last.from)} ${br(last.from).slice(0, 5)} a ${weekdayOf(last.to)} ${br(last.to).slice(0, 5)}${until})`;
  if (preset === "month") return `vs. ${last.from.slice(5, 7)}/${last.from.slice(0, 4)}${last.to.slice(8, 10) !== lastDayOfMonth(last.to) ? ` (até dia ${Number(last.to.slice(8, 10))}${until})` : ""}`;
  return `vs. ${br(last.from)} a ${br(last.to)}${until}`;
}

const lastDayOfMonth = (day: string) => {
  const [y, m] = day.split("-").map(Number);
  return String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0");
};

/** "Este mês": o mesmo mês CHEIO do ano passado (01 ao último dia), ex.: 01/12/2026 → 2025-12-01 a 2025-12-31. */
export function fullMonthLastYear(from: string) {
  const start = `${shiftYear(from).slice(0, 7)}-01`;
  return { from: start, to: `${start.slice(0, 8)}${lastDayOfMonth(start)}` };
}

/** Quanto do mês cheio do ano passado já foi feito (%), ou null sem base. Sem teto: passa de 100% quando supera. */
export function monthReachPct(current: number, fullMonth: number) {
  return Number.isFinite(current) && Number.isFinite(fullMonth) && fullMonth > 0 ? (current / fullMonth) * 100 : null;
}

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
