import { requireModule } from "@/lib/api-auth";
import { salesStoreScope } from "@/lib/app-sales";
import { yearSales, type YearNetwork } from "@/lib/sales-live/year-db";
import { scopeYear } from "@/lib/sales-live/scope";

/**
 * Ano até agora x ano passado, mês a mês (?network=franquias|ecommerce; padrão: rede própria). Na primeira vez o
 * histórico é somado em segundo plano: a resposta traz só o andamento (ready/total) até ficar pronto.
 */
export async function GET(request: Request) {
  const guard = await requireModule("vendas");
  if (guard.response) return guard.response;
  const stores = await salesStoreScope(guard.user.id);
  const param = new URL(request.url).searchParams.get("network");
  const network: YearNetwork = param === "franquias" ? "franchise" : param === "ecommerce" ? "ecommerce" : "own";
  // Gerente de loja não enxerga franquias nem loja online (vendas fora das lojas dele).
  if (stores !== null && network !== "own") {
    return Response.json({ error: "Sua visão é restrita às suas lojas." }, { status: 403 });
  }
  try {
    const year = await yearSales(network);
    return Response.json({ data: { ...year, snapshot: year.snapshot ? scopeYear(year.snapshot, stores) : null } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[vendas-ano]", network, error instanceof Error ? error.message : error);
    return Response.json({ error: "Não foi possível consultar as vendas do ano agora." }, { status: 503 });
  }
}
