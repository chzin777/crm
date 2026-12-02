import { referralErrorResponse, requireReferralRedemptions } from "@/lib/referrals/api";
import { runReferralSync } from "@/lib/referrals/server";

/** Valida agora as indicações em aberto contra as vendas do VMSet (a rotina também roda a cada 10 min). */
export async function POST() {
  const guard = await requireReferralRedemptions();
  if (guard.response) return guard.response;
  try {
    return Response.json({ data: await runReferralSync() });
  } catch (error) {
    return referralErrorResponse(error, "validar indicações");
  }
}
