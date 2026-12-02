import { z } from "zod";
import { actorOf, referralErrorResponse, requireReferralRedemptions } from "@/lib/referrals/api";
import { cancelReferral, notifyReferrer, redeemReward, releaseRewards, validateReferral } from "@/lib/referrals/server";

type Context = { params: Promise<{ id: string }> };
const body = z.object({
  action: z.enum(["redeem_referrer", "redeem_referred", "release", "cancel", "notify", "validate"]),
  reason: z.string().trim().max(300).optional(),
});

/** Baixa de prêmio (indicador ou indicado), liberar prêmios, reenviar aviso, validar agora ou cancelar. */
export async function PATCH(request: Request, context: Context) {
  const guard = await requireReferralRedemptions();
  if (guard.response) return guard.response;
  const { id } = await context.params;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ação inválida." }, { status: 400 });
  const actor = actorOf(guard.user);
  try {
    switch (parsed.data.action) {
      case "redeem_referrer":
        return Response.json({ data: await redeemReward(id, "referrer", actor) });
      case "redeem_referred":
        return Response.json({ data: await redeemReward(id, "referred", actor) });
      case "release":
        return Response.json({ data: await releaseRewards(id, actor.id) });
      case "notify":
        return Response.json({ data: await notifyReferrer(id) });
      case "validate":
        return Response.json({ data: { converted: await validateReferral(id) } });
      case "cancel":
        if (!parsed.data.reason) return Response.json({ error: "Informe o motivo do cancelamento." }, { status: 400 });
        return Response.json({ data: await cancelReferral(id, parsed.data.reason, actor) });
    }
  } catch (error) {
    return referralErrorResponse(error, parsed.data.action);
  }
}
