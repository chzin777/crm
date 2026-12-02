import { requireReferrals } from "@/lib/referrals/api";
import { referralSummary } from "@/lib/referrals/server";

/** KPIs: links, cliques, leads, compras, conversão e prêmios pendentes/resgatados. */
export async function GET(request: Request) {
  const guard = await requireReferrals();
  if (guard.response) return guard.response;
  const campaignId = new URL(request.url).searchParams.get("campaignId") || null;
  return Response.json({ data: await referralSummary(campaignId) }, { headers: { "Cache-Control": "no-store" } });
}
