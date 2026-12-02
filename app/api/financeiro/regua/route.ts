import { requireModule, requirePermission } from "@/lib/api-auth";
import { billingErrorResponse } from "@/lib/billing/api";
import { deleteStage, getStages, saveStage, stageImpact } from "@/lib/billing/service";

/** ?impact=3: envios na fila e já feitos da chamada (confirmação antes de excluir a etapa). */
export async function GET(request: Request) {
  const guard = await requireModule("financeiro");
  if (guard.response) return guard.response;
  try {
    const impact = new URL(request.url).searchParams.get("impact");
    if (impact) return Response.json(await stageImpact(impact));
    return Response.json({ stages: await getStages() });
  } catch (error) {
    return billingErrorResponse(error, "regua");
  }
}

export async function PUT(request: Request) {
  const guard = await requirePermission("financeiro.regua");
  if (guard.response) return guard.response;
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return Response.json({ stages: await saveStage(body, guard.user.id) });
  } catch (error) {
    return billingErrorResponse(error, "regua");
  }
}

/** Remove a última etapa extra da régua (?callNumber=3). */
export async function DELETE(request: Request) {
  const guard = await requirePermission("financeiro.regua");
  if (guard.response) return guard.response;
  try {
    return Response.json({ stages: await deleteStage(new URL(request.url).searchParams.get("callNumber")) });
  } catch (error) {
    return billingErrorResponse(error, "regua");
  }
}
