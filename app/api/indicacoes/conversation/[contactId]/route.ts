import { requireModule } from "@/lib/api-auth";
import { referralForContact } from "@/lib/referrals/server";

type Context = { params: Promise<{ contactId: string }> };

/** Selo do /chat: este atendimento veio de Indicação Premiada? Quem indicou e o prêmio do indicado. */
export async function GET(_request: Request, context: Context) {
  const guard = await requireModule("chat", "indicacoes");
  if (guard.response) return guard.response;
  const { contactId } = await context.params;
  return Response.json({ data: await referralForContact(contactId) }, { headers: { "Cache-Control": "no-store" } });
}
