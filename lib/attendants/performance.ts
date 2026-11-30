/**
 * Desempenho e metas dos atendentes (/atendentes), sem banco: escopo por perfil, classificação dos itens
 * (vendas confirmadas, em negociação, descartados), progresso da meta, premiação e ritmo por dia útil.
 * Testado em tests/attendants-performance.test.ts.
 */
import { isAttendanceEligible } from "@/lib/attendants/attribution";

/* ------------------------------------------------------------------ */
/* Escopo (RBAC)                                                       */
/* ------------------------------------------------------------------ */

/**
 * Quem o painel mostra. Atendente (não gestor) vê só a si mesmo: pedir outro atendente é 403, nunca "cai" no próprio
 * silenciosamente. Gestor vê todos (null) ou o atendente escolhido.
 */
export function resolveAttendantScope(input: { userId: string; manager: boolean; requested?: string | null }):
  { ok: true; attendantId: string | null } | { ok: false; status: 403; error: string } {
  const requested = input.requested?.trim() || null;
  if (input.manager) return { ok: true, attendantId: requested };
  if (requested && requested !== input.userId) return { ok: false, status: 403, error: "Você só pode consultar o seu próprio desempenho." };
  return { ok: true, attendantId: input.userId };
}

/* ------------------------------------------------------------------ */
/* Itens: vendas confirmadas, em validação, em negociação, descartados */
/* ------------------------------------------------------------------ */

export type PerformanceRecord = {
  id: string;
  conversationId: string;
  saleKey: string | null;
  attendantId: string | null;
  /** ISO do primeiro atendimento humano. */
  attendanceAt: string;
  /** Dia da nota (AAAA-MM-DD) quando há venda. */
  saleDate: string | null;
  store: string | null;
  targetStore: string | null;
  netAmount: number | null;
  aiStatus: string;
  aiQualified: boolean | null;
  manualDecision: boolean | null;
};

/**
 * confirmed: venda válida (conta na meta e na premiação). validating: venda ainda sem veredito (IA na fila).
 * negotiation: atendimento sem venda ainda (qualificado ou em análise) — lista de follow-up.
 * discarded: reprovado pela IA (interação superficial) ou pelo gestor.
 */
export type ItemCategory = "confirmed" | "validating" | "negotiation" | "discarded";

const rejected = (row: Pick<PerformanceRecord, "aiStatus" | "aiQualified" | "manualDecision">) =>
  row.manualDecision === false || (row.manualDecision === null && row.aiStatus === "completed" && row.aiQualified === false);

/** Categoria de cada registro; o registro da conversa some (null) quando a conversa já tem venda listada. */
export function categorizeRecords<T extends PerformanceRecord>(records: T[]): { record: T; category: ItemCategory }[] {
  const withSale = new Set(records.filter((row) => row.saleKey && !rejected(row)).map((row) => row.conversationId));
  const items: { record: T; category: ItemCategory }[] = [];
  for (const record of records) {
    if (record.saleKey) {
      items.push({ record, category: isAttendanceEligible(record) ? "confirmed" : rejected(record) ? "discarded" : "validating" });
      continue;
    }
    if (withSale.has(record.conversationId)) continue;
    items.push({ record, category: rejected(record) ? "discarded" : "negotiation" });
  }
  return items;
}

/** Filtro de loja: a venda vale pela loja do pedido; o atendimento sem venda, pela loja indicada na conversa. */
export function matchesStore(record: Pick<PerformanceRecord, "saleKey" | "store" | "targetStore">, store: string | null | undefined) {
  if (!store) return true;
  return (record.saleKey ? record.store : record.targetStore ?? record.store) === store;
}

/** Em negociação: qualificado pela IA/gestor (aguardando compra) ou ainda em análise. */
export function negotiationBreakdown(records: PerformanceRecord[]) {
  const items = categorizeRecords(records).filter((item) => item.category === "negotiation");
  const awaiting = items.filter((item) => isAttendanceEligible(item.record)).length;
  return { total: items.length, awaitingPurchase: awaiting, analyzing: items.length - awaiting };
}

/* ------------------------------------------------------------------ */
/* Meta, premiação e ritmo                                             */
/* ------------------------------------------------------------------ */

export type RewardRule = { mode: "sale" | "percentage"; value: number };
export type AttendantGoal = { salesTarget: number | null; revenueTarget: number | null; reward: RewardRule | null };

const cents = (value: number) => Math.round(value * 100);
const round2 = (value: number) => Math.round(value * 100) / 100;

/** Premiação das vendas válidas: R$ por venda ou % do faturamento líquido. */
export function rewardFor(rule: RewardRule, actual: { validSales: number; revenue: number }) {
  return rule.mode === "sale" ? round2(rule.value * actual.validSales) : Math.round(cents(actual.revenue) * rule.value / 100) / 100;
}

const DAY_MS = 86_400_000;
const dayIndex = (day: string) => Date.parse(`${day}T12:00:00Z`);
const weekday = (day: string) => new Date(dayIndex(day)).getUTCDay();
export const addDay = (day: string, amount: number) => new Date(dayIndex(day) + amount * DAY_MS).toISOString().slice(0, 10);

/** Dias úteis do comércio (segunda a sábado; loja de ótica abre sábado) entre `from` e `to`, inclusive. */
export function businessDaysBetween(from: string, to: string) {
  if (from > to) return 0;
  let count = 0;
  for (let day = from; day <= to; day = addDay(day, 1)) if (weekday(day) !== 0) count += 1;
  return count;
}

export const monthBounds = (day: string) => {
  const start = `${day.slice(0, 7)}-01`;
  const [year, month] = start.split("-").map(Number);
  const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return { start, end };
};

export type GoalStatus = "no_goal" | "achieved" | "on_track" | "behind";

export type GoalProgress = {
  salesTarget: number | null;
  revenueTarget: number | null;
  validSales: number;
  revenue: number;
  /** % da meta principal (vendas quando há meta de vendas; senão faturamento), limitado a exibição pelo front. */
  percent: number | null;
  salesPercent: number | null;
  revenuePercent: number | null;
  salesRemaining: number | null;
  revenueRemaining: number | null;
  businessDaysLeft: number;
  businessDaysElapsed: number;
  businessDaysTotal: number;
  /** Ritmo atual (por dia útil já decorrido) e necessário (por dia útil restante, contando hoje). */
  currentSalesPerDay: number;
  requiredSalesPerDay: number | null;
  currentRevenuePerDay: number;
  requiredRevenuePerDay: number | null;
  reward: number;
  status: GoalStatus;
};

/**
 * Progresso no mês de `today`: quanto falta, % atingido, ritmo atual × necessário e premiação estimada das vendas
 * válidas. Dias úteis restantes contam o dia de hoje (ainda dá para vender).
 */
export function goalProgress(goal: AttendantGoal | null, actual: { validSales: number; revenue: number }, today: string, fallbackReward: RewardRule): GoalProgress {
  const { start, end } = monthBounds(today);
  const total = businessDaysBetween(start, end);
  const left = businessDaysBetween(today, end);
  const elapsed = Math.max(1, businessDaysBetween(start, today));
  const salesTarget = goal?.salesTarget && goal.salesTarget > 0 ? goal.salesTarget : null;
  const revenueTarget = goal?.revenueTarget && goal.revenueTarget > 0 ? round2(goal.revenueTarget) : null;
  const salesPercent = salesTarget ? actual.validSales / salesTarget * 100 : null;
  const revenuePercent = revenueTarget ? actual.revenue / revenueTarget * 100 : null;
  const salesRemaining = salesTarget ? Math.max(0, salesTarget - actual.validSales) : null;
  const revenueRemaining = revenueTarget ? Math.max(0, round2(revenueTarget - actual.revenue)) : null;
  const percent = salesPercent ?? revenuePercent;
  const currentSalesPerDay = actual.validSales / elapsed;
  const currentRevenuePerDay = round2(actual.revenue / elapsed);
  const requiredSalesPerDay = salesRemaining === null ? null : left > 0 ? salesRemaining / left : salesRemaining;
  const requiredRevenuePerDay = revenueRemaining === null ? null : round2(left > 0 ? revenueRemaining / left : revenueRemaining);
  let status: GoalStatus = "no_goal";
  if (percent !== null) {
    const achieved = (salesPercent === null || salesPercent >= 100) && (revenuePercent === null || revenuePercent >= 100);
    // No ritmo: projeção do mês (ritmo atual × dias úteis do mês) alcança cada meta definida.
    const projectedSales = currentSalesPerDay * total;
    const projectedRevenue = currentRevenuePerDay * total;
    const onTrack = (salesTarget === null || projectedSales >= salesTarget) && (revenueTarget === null || projectedRevenue >= revenueTarget);
    status = achieved ? "achieved" : onTrack ? "on_track" : "behind";
  }
  return {
    salesTarget, revenueTarget, validSales: actual.validSales, revenue: round2(actual.revenue),
    percent, salesPercent, revenuePercent, salesRemaining, revenueRemaining,
    businessDaysLeft: left, businessDaysElapsed: elapsed, businessDaysTotal: total,
    currentSalesPerDay, requiredSalesPerDay, currentRevenuePerDay, requiredRevenuePerDay,
    reward: rewardFor(goal?.reward ?? fallbackReward, actual),
    status,
  };
}

/** Frase curta para a atendente: "Faltam 12 vendas para bater a meta do mês". */
export function remainingLabel(progress: Pick<GoalProgress, "salesRemaining" | "revenueRemaining" | "status">, money: (value: number) => string) {
  if (progress.status === "no_goal") return "Meta do mês ainda não definida";
  if (progress.status === "achieved") return "Meta do mês batida";
  if (progress.salesRemaining !== null && progress.salesRemaining > 0) return `Faltam ${progress.salesRemaining} ${progress.salesRemaining === 1 ? "venda" : "vendas"} para bater a meta do mês`;
  if (progress.revenueRemaining !== null && progress.revenueRemaining > 0) return `Faltam ${money(progress.revenueRemaining)} para bater a meta do mês`;
  return "Meta do mês batida";
}

/** Meta da equipe ("Todos"): soma das metas e das premiações de cada atendente (cada um com a sua regra). */
export function sumGoals(goals: AttendantGoal[]): AttendantGoal | null {
  if (!goals.length) return null;
  const sales = goals.reduce((sum, goal) => sum + (goal.salesTarget ?? 0), 0);
  const revenue = goals.reduce((sum, goal) => sum + (goal.revenueTarget ?? 0), 0);
  return { salesTarget: sales || null, revenueTarget: revenue ? round2(revenue) : null, reward: null };
}

/* ------------------------------------------------------------------ */
/* Gráficos                                                            */
/* ------------------------------------------------------------------ */

const brDay = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3_600_000).toISOString().slice(0, 10);

/** Por dia do período: atendimentos (conversas únicas) × vendas válidas (pela data da nota). */
export function dailyEvolution(records: PerformanceRecord[], from: string, to: string) {
  const days = new Map<string, { day: string; attendances: Set<string>; sales: number; revenue: number }>();
  for (let day = from; day <= to; day = addDay(day, 1)) days.set(day, { day, attendances: new Set(), sales: 0, revenue: 0 });
  for (const item of categorizeRecords(records)) {
    if (item.category === "discarded") continue;
    days.get(brDay(item.record.attendanceAt))?.attendances.add(item.record.conversationId);
    if (item.category === "confirmed" && item.record.saleDate) {
      const point = days.get(item.record.saleDate);
      if (point) {
        point.sales += 1;
        point.revenue = round2(point.revenue + (item.record.netAmount ?? 0));
      }
    }
  }
  return [...days.values()].map((point) => ({ day: point.day, attendances: point.attendances.size, sales: point.sales, revenue: point.revenue }));
}

/** Lojas que mais fecharam as vendas originadas no atendimento (vendas válidas). */
export function storeRanking(records: PerformanceRecord[], limit = 6) {
  const stores = new Map<string, { store: string; sales: number; revenue: number }>();
  for (const item of categorizeRecords(records)) {
    if (item.category !== "confirmed" || !item.record.store) continue;
    const entry = stores.get(item.record.store) ?? { store: item.record.store, sales: 0, revenue: 0 };
    entry.sales += 1;
    entry.revenue = round2(entry.revenue + (item.record.netAmount ?? 0));
    stores.set(item.record.store, entry);
  }
  return [...stores.values()].sort((a, b) => b.sales - a.sales || b.revenue - a.revenue || a.store.localeCompare(b.store, "pt-BR", { numeric: true })).slice(0, limit);
}

/* ------------------------------------------------------------------ */
/* NPS                                                                 */
/* ------------------------------------------------------------------ */

/** Notas de 0 a 10: média, % de promotores (9–10) e NPS (promotores − detratores). */
export function npsSummary(scores: number[]) {
  const valid = scores.filter((score) => Number.isFinite(score) && score >= 0 && score <= 10);
  if (!valid.length) return { responses: 0, average: null, promotersPercent: null, nps: null };
  const promoters = valid.filter((score) => score >= 9).length;
  const detractors = valid.filter((score) => score <= 6).length;
  return {
    responses: valid.length,
    average: Math.round(valid.reduce((sum, score) => sum + score, 0) / valid.length * 10) / 10,
    promotersPercent: Math.round(promoters / valid.length * 1000) / 10,
    nps: Math.round((promoters - detractors) / valid.length * 100),
  };
}
