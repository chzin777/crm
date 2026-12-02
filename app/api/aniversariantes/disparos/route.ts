import { requireModule } from "@/lib/api-auth";
import { birthdayDispatches } from "@/lib/birthdays-db";

/** /aniversariantes, aba Disparos: histórico dos envios de aniversário com funil (enviado/entregue/lido/falha) e custo. */
export async function GET() {
  const guard = await requireModule("aniversariantes", "campanhas");
  if (guard.response) return guard.response;
  try {
    return Response.json({ data: await birthdayDispatches(guard.user.id) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[aniversariantes] falha ao listar disparos:", error);
    return Response.json({ error: "Não foi possível carregar o histórico de disparos." }, { status: 500 });
  }
}
