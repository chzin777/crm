import { prisma } from "@/lib/prisma";
import { actorOf, campaignBody, campaignData, referralErrorResponse, requireReferralRules, requireReferrals } from "@/lib/referrals/api";

/** Campanhas/regras de indicação (ativas primeiro) com links, cliques e indicações de cada uma. */
export async function GET() {
  const guard = await requireReferrals();
  if (guard.response) return guard.response;
  const campaigns = await prisma.referralCampaign.findMany({ orderBy: [{ isActive: "desc" }, { createdAt: "desc" }], include: { _count: { select: { codes: true, referrals: true } } } });
  const clicks = await prisma.referralClick.groupBy({ by: ["campaignId"], _count: { _all: true } });
  const byCampaign = new Map(clicks.map((row) => [row.campaignId, row._count._all]));
  return Response.json({ data: campaigns.map(({ _count, ...campaign }) => ({ ...campaign, links: _count.codes, referrals: _count.referrals, clicks: byCampaign.get(campaign.id) ?? 0 })) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const guard = await requireReferralRules();
  if (guard.response) return guard.response;
  const parsed = campaignBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Campanha inválida." }, { status: 400 });
  try {
    const campaign = await prisma.referralCampaign.create({ data: { ...campaignData(parsed.data), createdBy: actorOf(guard.user).name } });
    return Response.json({ data: campaign }, { status: 201 });
  } catch (error) {
    return referralErrorResponse(error, "criar campanha");
  }
}
