import "server-only";
import { brDay } from "@/lib/br-time";
import { broadcastGoal } from "@/lib/sales-live/live-db";
import { networkGoalDb, networkRealized, storeGoalsSum } from "@/lib/sales-goals/network-db";
import { NetworkGoalError, goalsForMonthView, periodLabel, type NetworkGoal } from "@/lib/sales-goals/network";

export function networkErrorResponse(error: unknown) {
  if (error instanceof NetworkGoalError) return Response.json({ error: error.message }, { status: error.status });
  console.error("[metas/geral]", error);
  return Response.json({ error: "Não foi possível concluir. Tente novamente." }, { status: 500 });
}

/** Todas as telas do /vendas/ao-vivo recarregam a meta (o período de cada uma decide qual vale). */
export const notifyLiveGoal = () => broadcastGoal(null, null);

/** Metas Gerais que tocam o mês, cada uma com o realizado da rede e o progresso; mais a soma das metas das lojas do mês. */
export async function networkGoalsView(month: string) {
  const today = brDay();
  const goals = goalsForMonthView(await networkGoalDb.list(), month);
  const rows = await Promise.all(goals.map(async (goal: NetworkGoal) => {
    const [start, end] = goal.periodType === "daily_default" ? [today, today] : [goal.startDate, goal.endDate];
    const realized = await networkRealized(start, end);
    return {
      ...goal,
      label: periodLabel(goal),
      realized: realized.amount,
      orders: realized.orders,
      ticket: realized.orders ? Math.round((realized.amount / realized.orders) * 100) / 100 : 0,
      percent: goal.amount > 0 ? Math.round((realized.amount / goal.amount) * 1000) / 10 : 0,
      current: goal.periodType === "daily_default" || (goal.startDate <= today && goal.endDate >= today),
    };
  }));
  return { month, goals: rows, storesSum: await storeGoalsSum(month) };
}
