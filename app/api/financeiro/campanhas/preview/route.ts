import { requireModule } from "@/lib/api-auth";
import { billingErrorResponse, parseCampaignInput } from "@/lib/billing/api";
import { previewCampaign } from "@/lib/billing/service";

/** Prévia antes do disparo: encontrados, aptos, bloqueados por número inválido e por duplicidade. */
export async function POST(request: Request) {
  const guard = await requireModule("financeiro");
  if (guard.response) return guard.response;
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return Response.json(await previewCampaign(parseCampaignInput(body), { audienceOnly: body.audienceOnly === true }));
  } catch (error) {
    return billingErrorResponse(error, "preview");
  }
}
