import { getUserAccess, requireModule, requirePermission } from "@/lib/api-auth";
import { brDay } from "@/lib/br-time";
import { broadcastGoal } from "@/lib/sales-live/live-db";
import { normalizeGoalAmount } from "@/lib/sales-live/goal";
import { networkGoalDb, storeGoalsSum } from "@/lib/sales-goals/network-db";
import { NetworkGoalError, deleteNetworkGoal, quickEditTarget, resolveLiveGoal, saveNetworkGoal, type GoalPreset, type ResolvedGoal } from "@/lib/sales-goals/network";

const PRESETS: readonly GoalPreset[] = ["today", "week", "month", "custom"];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Período exibido na tela (padrão: hoje). */
function periodOf(source: { preset?: unknown; from?: unknown; to?: unknown }) {
  const today = brDay();
  const preset = PRESETS.find((value) => value === source.preset) ?? "today";
  const from = typeof source.from === "string" && ISO.test(source.from) ? source.from : today;
  const to = typeof source.to === "string" && ISO.test(source.to) && source.to >= from ? source.to : from;
  return { preset, range: preset === "today" ? { from: today, to: today } : { from, to } };
}

const storesOf = (value: string | null) => (value ?? "").split(",").map((code) => code.trim()).filter((code) => /^\d{1,6}$/.test(code));

/** Quem altera a meta: ação "Definir a Meta do Dia" (vendas.metaEditar) em /permissoes; admin sempre. */
async function canEditGoal(userId: string) {
  const access = await getUserAccess(userId);
  return Boolean(access?.permissions["vendas.metaEditar"]);
}

/** Formato do card (o mesmo de antes + origem e período da meta). */
const view = (resolved: ResolvedGoal | null) =>
  resolved
    ? {
        amount: resolved.amount, store: null, updatedBy: resolved.goal?.updatedBy ?? null, updatedAt: resolved.goal?.updatedAt ?? new Date(0).toISOString(),
        source: resolved.source, label: resolved.label, id: resolved.goal?.id ?? null, periodType: resolved.goal?.periodType ?? null,
      }
    : null;

async function resolve(preset: GoalPreset, range: { from: string; to: string }, stores: string[]) {
  const [goals, storeSum] = await Promise.all([
    networkGoalDb.list(),
    preset === "month" ? storeGoalsSum(range.from.slice(0, 7), stores) : Promise.resolve(0),
  ]);
  return resolveLiveGoal({ goals, preset, range, storesFiltered: stores.length > 0, storeGoalsSum: storeSum });
}

/**
 * Meta do período exibido (a mesma para qualquer usuário): visão da rede = Meta Geral de /vendas/metas
 * (sem ela, soma das metas das lojas no mês); lojas filtradas = soma das metas dessas lojas.
 */
export async function GET(request: Request) {
  const guard = await requireModule("vendas");
  if (guard.response) return guard.response;
  const params = new URL(request.url).searchParams;
  const { preset, range } = periodOf({ preset: params.get("preset"), from: params.get("from"), to: params.get("to") });
  const [resolved, canEdit] = await Promise.all([resolve(preset, range, storesOf(params.get("stores"))), canEditGoal(guard.user.id)]);
  return Response.json({ data: { goal: view(resolved), canEdit } }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * Lápis do /vendas/ao-vivo (visão da rede): grava na própria Meta Geral em vigor (ou cria a do período exibido;
 * em "Hoje", a Meta Diária Padrão), então /vendas/metas e /vendas/ao-vivo nunca divergem. { amount: null } remove.
 */
export async function PUT(request: Request) {
  const guard = await requirePermission("vendas.metaEditar");
  if (guard.response) return guard.response;
  const body = (await request.json().catch(() => null)) as { amount?: unknown; preset?: unknown; from?: unknown; to?: unknown } | null;
  const amount = normalizeGoalAmount(body?.amount ?? null);
  if (amount === "invalid") return Response.json({ error: "Meta inválida." }, { status: 400 });
  const { preset, range } = periodOf(body ?? {});
  const current = await resolve(preset, range, []);
  const inForce = current?.source === "global" ? current.goal : null;
  try {
    if (!amount) {
      if (inForce) await deleteNetworkGoal(networkGoalDb, inForce.id);
    } else {
      const target = quickEditTarget(preset, range, inForce);
      await saveNetworkGoal(networkGoalDb, {
        periodType: target.periodType, date: target.startDate, month: target.startDate.slice(0, 7), startDate: target.startDate, endDate: target.endDate,
        amount, ordersTarget: inForce?.ordersTarget ?? null, ticketTarget: inForce?.ticketTarget ?? null,
      }, guard.user.name ?? guard.user.email ?? guard.user.id, target.id);
    }
  } catch (error) {
    if (error instanceof NetworkGoalError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
  const goal = view(await resolve(preset, range, []));
  broadcastGoal(null, goal);
  return Response.json({ data: { goal, canEdit: true } });
}
