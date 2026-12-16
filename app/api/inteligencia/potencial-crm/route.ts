import { requireModule } from "@/lib/api-auth";
import { brDay } from "@/lib/br-time";
import { cached } from "@/lib/inteligencia/cache";
import { crmPotentialReport } from "@/lib/inteligencia/reports/crm";

/** Muda pouco durante o dia (a janela termina ontem) e cruza muitos dados: 1 h no Redis. */
const TTL = 60 * 60;

export async function GET() {
  const guard = await requireModule("inteligencia");
  if (guard.response) return guard.response;
  const today = brDay();
  try {
    return Response.json(await cached(`potencial-crm:v1:${today}`, TTL, () => crmPotentialReport(today)));
  } catch (error) {
    console.error("[potencial-crm]", error);
    return Response.json({ error: "Não foi possível montar o relatório agora. Tente de novo em instantes." }, { status: 503 });
  }
}
