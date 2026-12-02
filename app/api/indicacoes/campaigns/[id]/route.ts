import { prisma } from "@/lib/prisma";
import { campaignBody, campaignData, referralErrorResponse, requireReferralRules } from "@/lib/referrals/api";

type Context = { params: Promise<{ id: string }> };

/** Editar a regra: vale para indicações novas e para as que ainda aguardam compra. */
export async function PUT(request: Request, context: Context) {
  const guard = await requireReferralRules();
  if (guard.response) return guard.response;
  const { id } = await context.params;
  const parsed = campaignBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Campanha inválida." }, { status: 400 });
  try {
    const campaign = await prisma.referralCampaign.update({ where: { id }, data: campaignData(parsed.data) });
    return Response.json({ data: campaign });
  } catch (error) {
    return referralErrorResponse(error, "editar campanha");
  }
}

/** Campanha com links ou indicações só é desligada (o histórico fica); sem uso, é apagada. */
export async function DELETE(_request: Request, context: Context) {
  const guard = await requireReferralRules();
  if (guard.response) return guard.response;
  const { id } = await context.params;
  const used = await prisma.referralCode.count({ where: { campaignId: id } });
  if (used > 0) {
    await prisma.referralCampaign.updateMany({ where: { id }, data: { isActive: false } });
    return Response.json({ ok: true, deactivated: true });
  }
  await prisma.referralCampaign.deleteMany({ where: { id } });
  return Response.json({ ok: true, deleted: true });
}
