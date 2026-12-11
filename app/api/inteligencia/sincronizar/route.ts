import { requireModule } from "@/lib/api-auth";
import { runSync } from "@/lib/inteligencia/sync";

/** "Atualizar agora": uma rodada de sincronização com o VMSet (a trava no Redis impede rodadas em paralelo). */
export async function POST() {
  const guard = await requireModule("inteligencia");
  if (guard.response) return guard.response;
  const result = await runSync({ maxPages: 12 }).catch((error: unknown) => {
    console.error("[inteligencia/sincronizar]", error);
    return { error: true as const };
  });
  if (result && "error" in result) return Response.json({ error: "Não foi possível falar com o VMSet agora." }, { status: 503 });
  return Response.json(result ?? { skipped: "Já existe uma atualização em andamento." });
}
