import { requirePermission } from "@/lib/api-auth";
import { billingErrorResponse } from "@/lib/billing/api";
import { controlCampaign } from "@/lib/billing/service";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requirePermission("financeiro.disparar");
  if (guard.response) return guard.response;
  try {
    const { id } = await params;
    const body = (await request.json().catch(() => ({}))) as { action?: string };
    const action = body.action === "pause" || body.action === "resume" || body.action === "cancel" ? body.action : null;
    if (!action) return Response.json({ error: "Ação inválida." }, { status: 400 });
    await controlCampaign(id, action);
    return Response.json({ ok: true });
  } catch (error) {
    return billingErrorResponse(error, "campanhas");
  }
}
