import { requireModule } from "@/lib/api-auth";
import { birthdayDispatchDetail } from "@/lib/birthdays-db";

type Context = { params: Promise<{ id: string }> };

/** /aniversariantes, aba Disparos: um disparo com métricas, custo e cada pessoa (status, falha e resposta). */
export async function GET(_request: Request, context: Context) {
  const guard = await requireModule("aniversariantes", "campanhas");
  if (guard.response) return guard.response;
  const { id } = await context.params;
  try {
    const detail = await birthdayDispatchDetail(id);
    if (!detail) return Response.json({ error: "Disparo de aniversário não encontrado." }, { status: 404 });
    return Response.json({ data: detail }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[aniversariantes] falha ao detalhar disparo:", error);
    return Response.json({ error: "Não foi possível carregar o disparo." }, { status: 500 });
  }
}
