import { requireModule, requirePermission } from "@/lib/api-auth";
import { billingErrorResponse } from "@/lib/billing/api";
import { billingPipeline, getPipelineStages, savePipelineStages } from "@/lib/billing/service";
import { parseFilters } from "@/lib/billing/rules";

/** Régua + pipeline de cobrança: indicadores por chamada e estágios com quantidade e R$, nos filtros escolhidos. */
export async function POST(request: Request) {
  const guard = await requireModule("financeiro");
  if (guard.response) return guard.response;
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const parsed = parseFilters(body.filters);
    if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
    return Response.json(await billingPipeline(parsed.filters));
  } catch (error) {
    return billingErrorResponse(error, "regua/pipeline");
  }
}

/** Etapas configuradas do pipeline (nome, ordem, gatilho de entrada automática). */
export async function GET() {
  const guard = await requireModule("financeiro");
  if (guard.response) return guard.response;
  try {
    return Response.json({ pipelineStages: await getPipelineStages() });
  } catch (error) {
    return billingErrorResponse(error, "regua/pipeline");
  }
}

/** Salva as etapas do pipeline ({ stages: [...] }) ou volta ao padrão ({ stages: null }). */
export async function PUT(request: Request) {
  const guard = await requirePermission("financeiro.regua");
  if (guard.response) return guard.response;
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return Response.json({ pipelineStages: await savePipelineStages(body.stages === null ? null : body.stages, guard.user.id) });
  } catch (error) {
    return billingErrorResponse(error, "regua/pipeline");
  }
}
