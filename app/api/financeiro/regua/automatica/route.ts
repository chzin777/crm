import { requireModule, requirePermission } from "@/lib/api-auth";
import { billingErrorResponse } from "@/lib/billing/api";
import { getAutoRegua, saveAutoRegua } from "@/lib/billing/service";

/** Régua automática: liga/desliga, horário diário e trava de atraso máximo; traz a última execução. */
export async function GET() {
  const guard = await requireModule("financeiro");
  if (guard.response) return guard.response;
  try {
    return Response.json({ auto: await getAutoRegua() });
  } catch (error) {
    return billingErrorResponse(error, "regua-automatica");
  }
}

export async function PUT(request: Request) {
  const guard = await requirePermission("financeiro.regua");
  if (guard.response) return guard.response;
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return Response.json({ auto: await saveAutoRegua(body, guard.user.id) });
  } catch (error) {
    return billingErrorResponse(error, "regua-automatica");
  }
}
