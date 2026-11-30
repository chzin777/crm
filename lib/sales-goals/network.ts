/**
 * Meta Geral (Rede): meta consolidada da empresa, sem loja nem vendedor (scope = "global", storeId/sellerId nulos).
 * Períodos: dia, mês, período personalizado e Meta Diária Padrão (vale para qualquer dia sem meta própria).
 * Puro (sem banco): o acesso ao banco entra pela interface NetworkGoalDb (Prisma em produção, memória nos testes).
 * Testado em tests/network-goals.test.ts.
 */

export type NetworkPeriodType = "day" | "month" | "range" | "daily_default";
export const NETWORK_PERIOD_TYPES: readonly NetworkPeriodType[] = ["day", "month", "range", "daily_default"];

/** Datas-sentinela da Meta Diária Padrão (não tem período: vale para qualquer dia). */
export const DEFAULT_START = "0001-01-01";
export const DEFAULT_END = "9999-12-31";

export const MAX_NETWORK_GOAL = 1_000_000_000;
export const MAX_RANGE_DAYS = 366;

export type NetworkGoal = {
  id: string;
  scope: "global";
  storeId: null;
  sellerId: null;
  periodType: NetworkPeriodType;
  startDate: string;
  endDate: string;
  amount: number;
  ordersTarget: number | null;
  ticketTarget: number | null;
  updatedBy: string | null;
  updatedAt: string;
};

export type NetworkGoalInput = Pick<NetworkGoal, "periodType" | "startDate" | "endDate" | "amount" | "ordersTarget" | "ticketTarget">;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const validDay = (day: string) => ISO.test(day) && new Date(`${day}T12:00:00Z`).toISOString().slice(0, 10) === day;
export const lastDayOfMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

const optionalNumber = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : Number.isFinite(number) && number === 0 ? null : NaN;
};

/** Corpo da tela → meta validada (período normalizado em início/fim) ou a mensagem de erro. */
export function parseNetworkGoalInput(raw: unknown): { ok: true; value: NetworkGoalInput } | { ok: false; error: string } {
  const input = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const periodType = NETWORK_PERIOD_TYPES.find((type) => type === input.periodType);
  if (!periodType) return { ok: false, error: "Escolha o tipo de período da meta." };
  let startDate = "";
  let endDate = "";
  if (periodType === "day") {
    startDate = endDate = String(input.date ?? input.startDate ?? "");
    if (!validDay(startDate)) return { ok: false, error: "Informe o dia da meta." };
  } else if (periodType === "month") {
    const month = String(input.month ?? String(input.startDate ?? "").slice(0, 7));
    if (!MONTH.test(month)) return { ok: false, error: "Informe o mês da meta (MM/AAAA)." };
    startDate = `${month}-01`;
    endDate = lastDayOfMonth(month);
  } else if (periodType === "range") {
    startDate = String(input.startDate ?? "");
    endDate = String(input.endDate ?? "");
    if (!validDay(startDate) || !validDay(endDate)) return { ok: false, error: "Informe o início e o fim do período." };
    if (startDate > endDate) return { ok: false, error: "O início do período deve ser antes do fim." };
    if (daysBetween(startDate, endDate) >= MAX_RANGE_DAYS) return { ok: false, error: `Período de até ${MAX_RANGE_DAYS} dias.` };
  } else {
    startDate = DEFAULT_START;
    endDate = DEFAULT_END;
  }
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_NETWORK_GOAL) return { ok: false, error: "Informe o valor da meta em R$." };
  const orders = optionalNumber(input.ordersTarget);
  const ticket = optionalNumber(input.ticketTarget);
  if (Number.isNaN(orders) || Number.isNaN(ticket)) return { ok: false, error: "Meta de pedidos e ticket médio devem ser números positivos." };
  return {
    ok: true,
    value: {
      periodType, startDate, endDate,
      amount: Math.round(amount * 100) / 100,
      ordersTarget: orders === null ? null : Math.round(orders),
      ticketTarget: ticket === null ? null : Math.round(ticket * 100) / 100,
    },
  };
}

/** Rótulo do período ("30/11/2026", "11/2026", "01/11 a 15/11/2026", "Meta diária padrão"). */
export function periodLabel(goal: Pick<NetworkGoal, "periodType" | "startDate" | "endDate">) {
  const br = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
  if (goal.periodType === "daily_default") return "Meta diária padrão";
  if (goal.periodType === "day") return br(goal.startDate);
  if (goal.periodType === "month") return `${goal.startDate.slice(5, 7)}/${goal.startDate.slice(0, 4)}`;
  return `${br(goal.startDate)} a ${br(goal.endDate)}`;
}

/** Duas metas do mesmo tipo com períodos que se cruzam (período personalizado) seriam conflitantes. */
export function conflicting(goals: NetworkGoal[], input: NetworkGoalInput, ignoreId?: string) {
  return goals.find((goal) => {
    if (goal.id === ignoreId || goal.periodType !== input.periodType) return false;
    if (goal.startDate === input.startDate && goal.endDate === input.endDate) return true;
    return input.periodType === "range" && goal.startDate <= input.endDate && input.startDate <= goal.endDate;
  }) ?? null;
}

// ---------------------------------------------------------------- resolução para /vendas/ao-vivo

export type GoalPreset = "today" | "week" | "month" | "custom";
export type ResolvedGoal = {
  amount: number;
  source: "global" | "stores";
  /** Meta Geral em vigor (para editar pelo lápis do /vendas/ao-vivo). */
  goal: NetworkGoal | null;
  label: string;
};

/**
 * Meta Geral do período exibido no /vendas/ao-vivo:
 * 1) meta com exatamente o mesmo período (dia, período personalizado ou o mês inteiro);
 * 2) "Este mês" (do dia 1º até hoje): a meta do mês;
 * 3) um dia só: a meta do dia > a Meta Diária Padrão.
 */
export function resolveNetworkGoal(goals: NetworkGoal[], preset: GoalPreset, range: { from: string; to: string }): NetworkGoal | null {
  const active = goals.filter((goal) => goal.amount > 0);
  const singleDay = range.from === range.to;
  const exact = active.filter((goal) => goal.periodType !== "daily_default" && goal.startDate === range.from && goal.endDate === range.to);
  const byPriority = (type: NetworkPeriodType) => exact.find((goal) => goal.periodType === type);
  if (singleDay) return byPriority("day") ?? byPriority("range") ?? active.find((goal) => goal.periodType === "daily_default") ?? null;
  const found = byPriority("range") ?? byPriority("month");
  if (found) return found;
  if (preset === "month") return active.find((goal) => goal.periodType === "month" && goal.startDate === range.from && goal.startDate.slice(0, 7) === range.to.slice(0, 7)) ?? null;
  return null;
}

/** Rótulo do card de faturamento conforme a meta em vigor. */
export function goalTitle(preset: GoalPreset, source?: ResolvedGoal["source"] | null) {
  const base = preset === "today" ? "Meta do dia" : preset === "month" ? "Meta do mês" : preset === "week" ? "Meta da semana" : "Meta do período";
  return source === "stores" ? `${base} · soma das lojas` : source === "global" ? `${base} · Meta Geral` : base;
}

/**
 * Hierarquia do /vendas/ao-vivo:
 * - visão da rede (sem filtro de loja): Meta Geral do período; sem ela, a soma das metas das lojas do mês ("Este mês");
 * - lojas filtradas: nunca a Meta Geral; soma das metas mensais das lojas filtradas ("Este mês").
 */
export function resolveLiveGoal(input: {
  goals: NetworkGoal[];
  preset: GoalPreset;
  range: { from: string; to: string };
  storesFiltered: boolean;
  storeGoalsSum: number;
}): ResolvedGoal | null {
  if (!input.storesFiltered) {
    const goal = resolveNetworkGoal(input.goals, input.preset, input.range);
    if (goal) return { amount: goal.amount, source: "global", goal, label: periodLabel(goal) };
  }
  if (input.preset === "month" && input.storeGoalsSum > 0) {
    return { amount: Math.round(input.storeGoalsSum * 100) / 100, source: "stores", goal: null, label: input.storesFiltered ? "Lojas filtradas" : "Soma das lojas" };
  }
  return null;
}

/** Meta que o lápis do /vendas/ao-vivo altera: a que está em vigor ou, sem ela, a do período exibido. */
export function quickEditTarget(preset: GoalPreset, range: { from: string; to: string }, current: NetworkGoal | null): Omit<NetworkGoalInput, "amount" | "ordersTarget" | "ticketTarget"> & { id: string | null } {
  if (current) return { id: current.id, periodType: current.periodType, startDate: current.startDate, endDate: current.endDate };
  if (preset === "today") return { id: null, periodType: "daily_default", startDate: DEFAULT_START, endDate: DEFAULT_END };
  if (preset === "month") return { id: null, periodType: "month", startDate: range.from, endDate: lastDayOfMonth(range.from.slice(0, 7)) };
  return { id: null, periodType: range.from === range.to ? "day" : "range", startDate: range.from, endDate: range.to };
}

// ---------------------------------------------------------------- gravação (independente do banco)

export type NetworkGoalRow = Omit<NetworkGoal, "updatedAt"> & { updatedAt: Date | string };

export interface NetworkGoalDb {
  list(): Promise<NetworkGoal[]>;
  /** Upsert pela chave única (scope, periodType, startDate, endDate) ou atualização por id. */
  save(input: NetworkGoalInput & { id: string | null; updatedBy: string | null }): Promise<NetworkGoal>;
  remove(id: string): Promise<boolean>;
}

export class NetworkGoalError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "NetworkGoalError";
  }
}

/** Cria ou edita (por id) a Meta Geral; recusa período que conflita com outra meta do mesmo tipo. */
export async function saveNetworkGoal(db: NetworkGoalDb, raw: unknown, by: string | null, id: string | null = null) {
  const parsed = parseNetworkGoalInput(raw);
  if (!parsed.ok) throw new NetworkGoalError(parsed.error);
  const goals = await db.list();
  if (id && !goals.some((goal) => goal.id === id)) throw new NetworkGoalError("Meta não encontrada.", 404);
  const clash = conflicting(goals, parsed.value, id ?? undefined);
  // Mesmo período e tipo sem id: é a mesma meta (upsert seguro), não duplica.
  const sameKey = clash && clash.startDate === parsed.value.startDate && clash.endDate === parsed.value.endDate;
  if (clash && (id || !sameKey)) throw new NetworkGoalError(`Já existe Meta Geral para ${periodLabel(clash)}.`, 409);
  return db.save({ ...parsed.value, id: id ?? (sameKey ? clash!.id : null), updatedBy: by });
}

export async function deleteNetworkGoal(db: NetworkGoalDb, id: string) {
  if (!(await db.remove(id))) throw new NetworkGoalError("Meta não encontrada.", 404);
}

/** Metas da tela /vendas/metas: as que tocam o mês escolhido + a Meta Diária Padrão, mais recentes primeiro. */
export function goalsForMonthView(goals: NetworkGoal[], month: string) {
  const start = `${month}-01`;
  const end = lastDayOfMonth(month);
  const order: Record<NetworkPeriodType, number> = { month: 0, range: 1, day: 2, daily_default: 3 };
  return goals
    .filter((goal) => goal.periodType === "daily_default" || (goal.startDate <= end && goal.endDate >= start))
    .sort((a, b) => order[a.periodType] - order[b.periodType] || a.startDate.localeCompare(b.startDate));
}
