import { requireModule } from "@/lib/api-auth";
import { intParam } from "@/lib/inteligencia/api";
import { resolvePeriods } from "@/lib/inteligencia/periods";
import { SHELF_CATEGORIES } from "@/lib/inteligencia/reports/common";
import { idleItems } from "@/lib/inteligencia/reports/stock";

/** Produtos parados de uma loja, paginados direto no banco (LIMIT/OFFSET). */
export async function GET(request: Request) {
  const guard = await requireModule("inteligencia");
  if (guard.response) return guard.response;
  const params = new URL(request.url).searchParams;
  const periods = resolvePeriods(params);
  if ("error" in periods) return Response.json({ error: periods.error }, { status: 400 });
  const store = Number(params.get("loja"));
  if (!Number.isInteger(store) || store <= 0) return Response.json({ error: "Informe a loja." }, { status: 400 });
  const categories = params.get("categorias")?.split(",").filter(Boolean) ?? SHELF_CATEGORIES;
  try {
    return Response.json(await idleItems(store, categories, periods.from, periods.to, intParam(params, "pagina", 1), intParam(params, "tamanho", 25)));
  } catch (error) {
    console.error("[parados]", error);
    return Response.json({ error: "Não foi possível consultar agora." }, { status: 503 });
  }
}
