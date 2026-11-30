import { requireModule, requirePermission } from "@/lib/api-auth";
import { billingErrorResponse, parseCampaignInput } from "@/lib/billing/api";
import { createCampaign, listCampaigns } from "@/lib/billing/service";

export async function GET() {
  const guard = await requireModule("financeiro");
  if (guard.response) return guard.response;
  try {
    return Response.json({ campaigns: await listCampaigns() });
  } catch (error) {
    return billingErrorResponse(error, "campanhas");
  }
}

export async function POST(request: Request) {
  const guard = await requirePermission("financeiro.disparar");
  if (guard.response) return guard.response;
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const campaign = await createCampaign(parseCampaignInput(body), guard.user);
    return Response.json({ campaign }, { status: 201 });
  } catch (error) {
    return billingErrorResponse(error, "campanhas");
  }
}
