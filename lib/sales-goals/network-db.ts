import "server-only";
import { prisma } from "@/lib/prisma";
import { goalMonthKey } from "@/lib/seller-goals-shared";
import { brDay } from "@/lib/br-time";
import type { NetworkGoal, NetworkGoalDb, NetworkPeriodType } from "@/lib/sales-goals/network";

type Row = {
  id: string; periodType: string; startDate: string; endDate: string; amount: unknown; ordersTarget: number | null; ticketTarget: unknown;
  updatedByName: string | null; updatedAt: Date;
};

const toGoal = (row: Row): NetworkGoal => ({
  id: row.id, scope: "global", storeId: null, sellerId: null, periodType: row.periodType as NetworkPeriodType, startDate: row.startDate, endDate: row.endDate,
  amount: Number(row.amount), ordersTarget: row.ordersTarget, ticketTarget: row.ticketTarget === null ? null : Number(row.ticketTarget),
  updatedBy: row.updatedByName, updatedAt: row.updatedAt.toISOString(),
});

/** Metas Gerais no Postgres (tabela network_goals, prisma/network-goals.sql). */
export const networkGoalDb: NetworkGoalDb = {
  async list() {
    return (await prisma.networkGoal.findMany({ where: { scope: "global" }, orderBy: { startDate: "asc" } })).map(toGoal);
  },
  async save(input) {
    const data = {
      periodType: input.periodType, startDate: input.startDate, endDate: input.endDate, amount: input.amount,
      ordersTarget: input.ordersTarget, ticketTarget: input.ticketTarget, updatedByName: input.updatedBy,
    };
    if (input.id) return toGoal(await prisma.networkGoal.update({ where: { id: input.id }, data }));
    const key = { scope: "global", periodType: input.periodType, startDate: input.startDate, endDate: input.endDate };
    return toGoal(await prisma.networkGoal.upsert({ where: { scope_periodType_startDate_endDate: key }, create: { ...key, ...data, storeId: null, sellerId: null }, update: data }));
  },
  async remove(id) {
    const removed = await prisma.networkGoal.deleteMany({ where: { id, scope: "global" } });
    return removed.count > 0;
  },
};

/** Realizado da rede no período (vendas faturadas do espelho do VMSet), até hoje. */
export async function networkRealized(startDate: string, endDate: string) {
  const today = brDay();
  const until = endDate > today ? today : endDate;
  if (startDate > until) return { amount: 0, orders: 0 };
  const [row] = await prisma.$queryRaw<{ amount: number; orders: number }[]>`
    SELECT coalesce(sum(amount), 0)::float8 AS amount, count(DISTINCT (store, "orderNumber"))::int AS orders
    FROM "VmsetSale"
    WHERE type = 'Venda' AND "orderDate" >= ${startDate}::date AND "orderDate" <= ${until}::date`;
  return { amount: Math.round((row?.amount ?? 0) * 100) / 100, orders: row?.orders ?? 0 };
}

/** Soma das metas mensais das lojas (= soma dos vendedores), opcionalmente só das lojas informadas (códigos do ERP). */
export async function storeGoalsSum(month: string, stores: string[] = []) {
  const numbers = stores.map((code) => Number(code)).filter((value) => Number.isInteger(value));
  const result = await prisma.sellerGoal.aggregate({
    _sum: { amount: true },
    where: { month: goalMonthKey(month), ...(stores.length ? { storeNumber: { in: numbers } } : {}) },
  });
  return Number(result._sum.amount ?? 0);
}
