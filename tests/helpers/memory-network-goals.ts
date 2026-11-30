import type { NetworkGoal, NetworkGoalDb } from "@/lib/sales-goals/network";

/** Banco em memória com a mesma chave única da tabela network_goals (scope, periodType, startDate, endDate). */
export function memoryNetworkGoalDb() {
  const rows = new Map<string, NetworkGoal>();
  let seq = 0;
  const db: NetworkGoalDb & { rows: Map<string, NetworkGoal>; clear(): void } = {
    rows,
    clear() {
      rows.clear();
      seq = 0;
    },
    async list() {
      return [...rows.values()].map((row) => ({ ...row }));
    },
    async save(input) {
      const existing = input.id
        ? rows.get(input.id)
        : [...rows.values()].find((row) => row.periodType === input.periodType && row.startDate === input.startDate && row.endDate === input.endDate);
      const clash = [...rows.values()].find((row) => row.id !== existing?.id && row.periodType === input.periodType && row.startDate === input.startDate && row.endDate === input.endDate);
      if (clash) throw new Error("unique violation");
      const goal: NetworkGoal = {
        id: existing?.id ?? `g${++seq}`, scope: "global", storeId: null, sellerId: null,
        periodType: input.periodType, startDate: input.startDate, endDate: input.endDate, amount: input.amount,
        ordersTarget: input.ordersTarget, ticketTarget: input.ticketTarget, updatedBy: input.updatedBy, updatedAt: new Date().toISOString(),
      };
      rows.set(goal.id, goal);
      return { ...goal };
    },
    async remove(id) {
      return rows.delete(id);
    },
  };
  return db;
}
