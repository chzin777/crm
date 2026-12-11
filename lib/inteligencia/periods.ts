/** Períodos de análise e de comparação (datas YYYY-MM-DD, intervalos fechados). Usado no servidor e na tela. */

export type Preset = "7d" | "30d" | "90d" | "12m" | "mes-atual" | "mes-anterior" | "personalizado";
export type Comparison = "anterior" | "mes-anterior" | "ano-anterior";

export const PRESETS: { value: Exclude<Preset, "personalizado">; label: string; title: string }[] = [
  { value: "7d", label: "7 dias", title: "Últimos 7 dias" },
  { value: "30d", label: "30 dias", title: "Últimos 30 dias" },
  { value: "mes-atual", label: "Este mês", title: "Do dia 1º até ontem" },
  { value: "mes-anterior", label: "Mês passado", title: "O mês anterior inteiro" },
  { value: "90d", label: "90 dias", title: "Últimos 90 dias" },
  { value: "12m", label: "12 meses", title: "Últimos 12 meses" },
];

export const COMPARISONS: { value: Comparison; label: string; hint: string }[] = [
  { value: "anterior", label: "Período anterior", hint: "mesmo número de dias, logo antes" },
  { value: "mes-anterior", label: "Mês anterior", hint: "mesmas datas, um mês antes" },
  { value: "ano-anterior", label: "Ano anterior", hint: "mesmas datas, um ano antes" },
];

const DAY = 86_400_000;
const parse = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => iso(new Date(parse(s).getTime() + n * DAY));
export const daysBetween = (from: string, to: string) => Math.round((parse(to).getTime() - parse(from).getTime()) / DAY) + 1;

/** Mesmo dia em outro mês (31/03 − 1 mês = 28/02 ou 29/02). */
export function shiftMonths(s: string, months: number): string {
  const d = parse(s);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), last));
  return iso(target);
}

export function todayBR(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

/** Datas do período escolhido (sempre até ontem: o dia de hoje ainda está acontecendo). */
export function presetRange(preset: Preset, today = todayBR()): [string, string] {
  const yesterday = addDays(today, -1);
  if (preset === "7d") return [addDays(yesterday, -6), yesterday];
  if (preset === "12m") return [addDays(shiftMonths(yesterday, -12), 1), yesterday];
  if (preset === "30d") return [addDays(yesterday, -29), yesterday];
  if (preset === "90d") return [addDays(yesterday, -89), yesterday];
  if (preset === "mes-atual") {
    const first = `${today.slice(0, 8)}01`;
    return first > yesterday ? [shiftMonths(first, -1), addDays(first, -1)] : [first, yesterday];
  }
  const first = `${today.slice(0, 8)}01`;
  return [shiftMonths(first, -1), addDays(first, -1)];
}

export function comparisonRange(from: string, to: string, comparison: Comparison): [string, string] {
  if (comparison === "ano-anterior") return [shiftMonths(from, -12), shiftMonths(to, -12)];
  if (comparison === "mes-anterior") {
    // Mês cheio compara com o mês anterior cheio.
    const fullMonth = from.endsWith("-01") && addDays(to, 1).endsWith("-01") && from.slice(0, 7) === to.slice(0, 7);
    if (fullMonth) {
      const start = shiftMonths(from, -1);
      return [start, addDays(from, -1)];
    }
    return [shiftMonths(from, -1), shiftMonths(to, -1)];
  }
  const length = daysBetween(from, to);
  return [addDays(from, -length), addDays(from, -1)];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export type Periods = { from: string; to: string; cmpFrom: string; cmpTo: string; comparison: Comparison; days: number; cmpDays: number };

/** Lê ?de=&ate=&comparar= e devolve os dois intervalos (ou um erro legível). */
export function resolvePeriods(params: URLSearchParams): Periods | { error: string } {
  const today = todayBR();
  const yesterday = addDays(today, -1);
  let from = params.get("de") ?? "";
  let to = params.get("ate") ?? "";
  if (!DATE.test(from) || !DATE.test(to)) [from, to] = presetRange("30d", today);
  if (to > yesterday) to = yesterday;
  if (from > to) return { error: "A data inicial precisa ser antes da final." };
  if (daysBetween(from, to) > 366) return { error: "Escolha um período de até 1 ano." };
  const comparison = (["anterior", "mes-anterior", "ano-anterior"] as const).find((c) => c === params.get("comparar")) ?? "anterior";
  const [cmpFrom, cmpTo] = comparisonRange(from, to, comparison);
  return { from, to, cmpFrom, cmpTo, comparison, days: daysBetween(from, to), cmpDays: daysBetween(cmpFrom, cmpTo) };
}

export const dateBR = (s: string) => s.split("-").reverse().join("/");
