import { requirePermission } from "@/lib/api-auth";
import { networkGoalDb } from "@/lib/sales-goals/network-db";
import { deleteNetworkGoal, saveNetworkGoal } from "@/lib/sales-goals/network";
import { networkErrorResponse, notifyLiveGoal } from "@/lib/sales-goals/network-api";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requirePermission("metas.geral");
  if (guard.response) return guard.response;
  try {
    const { id } = await params;
    const goal = await saveNetworkGoal(networkGoalDb, await request.json().catch(() => null), guard.user.name ?? guard.user.email ?? null, id);
    notifyLiveGoal();
    return Response.json({ data: goal });
  } catch (error) {
    return networkErrorResponse(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requirePermission("metas.geral");
  if (guard.response) return guard.response;
  try {
    const { id } = await params;
    await deleteNetworkGoal(networkGoalDb, id);
    notifyLiveGoal();
    return Response.json({ ok: true });
  } catch (error) {
    return networkErrorResponse(error);
  }
}
