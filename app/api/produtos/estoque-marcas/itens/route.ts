import { requireModule } from "@/lib/api-auth";
import { intParam } from "@/lib/inteligencia/api";
import { BRAND_STOCK_CATEGORIES } from "@/lib/inteligencia/brand-stock";
import { brandStockProducts } from "@/lib/inteligencia/reports/brand-stock";

/** Produtos de uma marca e/ou loja com saldo, paginados. */
export async function GET(request: Request) {
  const guard = await requireModule("produtos");
  if (guard.response) return guard.response;
  const params = new URL(request.url).searchParams;
  const brand = params.get("marca") || null;
  const store = intParam(params, "loja", 0) || null;
  if (!brand && !store) return Response.json({ error: "Informe a marca ou a loja." }, { status: 400 });
  const asked = params.get("categorias")?.split(",") ?? BRAND_STOCK_CATEGORIES;
  const categories = BRAND_STOCK_CATEGORIES.filter((c) => asked.includes(c));
  try {
    return Response.json(await brandStockProducts({ brand, store, region: params.get("regiao") || null, categories }, intParam(params, "pagina", 1), 25));
  } catch (error) {
    console.error("[estoque-marcas/itens]", error);
    return Response.json({ error: "Não foi possível consultar agora." }, { status: 503 });
  }
}
