import { requireModule } from "@/lib/api-auth";
import { cached, dataVersion } from "@/lib/inteligencia/cache";
import { brandStockReport } from "@/lib/inteligencia/reports/brand-stock";

/** Estoque das lojas ativas por marca (espelho do VMSet, atualizado a cada 15 min). */
export async function GET() {
  const guard = await requireModule("produtos");
  if (guard.response) return guard.response;
  try {
    return Response.json(await cached(`estoque-marcas:${await dataVersion()}`, 30 * 60, brandStockReport));
  } catch (error) {
    console.error("[estoque-marcas]", error);
    return Response.json({ error: "Não foi possível carregar o estoque agora. Tente de novo em instantes." }, { status: 503 });
  }
}
