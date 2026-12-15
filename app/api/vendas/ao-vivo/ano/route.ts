import { requireModule } from "@/lib/api-auth";
import { yearSales, type YearNetwork } from "@/lib/sales-live/year-db";

/**
 * Ano até agora x ano passado, mês a mês (?network=franquias|ecommerce; padrão: rede própria). Na primeira vez o
 * histórico é somado em segundo plano: a resposta traz só o andamento (ready/total) até ficar pronto.
 */
export async function GET(request: Request) {
  const guard = await requireModule("vendas");
  if (guard.response) return guard.response;
  const param = new URL(request.url).searchParams.get("network");
  const network: YearNetwork = param === "franquias" ? "franchise" : param === "ecommerce" ? "ecommerce" : "own";
  try {
    return Response.json({ data: await yearSales(network) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[vendas-ano]", network, error instanceof Error ? error.message : error);
    return Response.json({ error: "Não foi possível consultar as vendas do ano agora." }, { status: 503 });
  }
}
