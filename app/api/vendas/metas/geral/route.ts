import { getUserAccess, requireModule, requirePermission } from "@/lib/api-auth";
import { goalMonthKey } from "@/lib/seller-goals-shared";
import { networkGoalDb } from "@/lib/sales-goals/network-db";
import { saveNetworkGoal } from "@/lib/sales-goals/network";
import { networkErrorResponse, networkGoalsView, notifyLiveGoal } from "@/lib/sales-goals/network-api";

/** Meta Geral (Rede) do mês: metas da rede (sem loja/vendedor), realizado e soma das metas das lojas. */
export async function GET(request: Request) {
  const guard = await requireModule("metas");
  if (guard.response) return guard.response;
  try {
    const month = goalMonthKey(new URL(request.url).searchParams.get("month"));
    const [view, access] = await Promise.all([networkGoalsView(month), getUserAccess(guard.user.id)]);
    return Response.json({ data: { ...view, canEdit: Boolean(access?.permissions["metas.geral"]) } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return networkErrorResponse(error);
  }
}

/** Cria a Meta Geral (mesmo período e tipo = atualiza a existente, sem duplicar). */
export async function POST(request: Request) {
  const guard = await requirePermission("metas.geral");
  if (guard.response) return guard.response;
  try {
    const goal = await saveNetworkGoal(networkGoalDb, await request.json().catch(() => null), guard.user.name ?? guard.user.email ?? null);
    notifyLiveGoal();
    return Response.json({ data: goal }, { status: 201 });
  } catch (error) {
    return networkErrorResponse(error);
  }
}
