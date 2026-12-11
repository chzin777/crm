import { requireModule } from "@/lib/api-auth";
import { cached, dataVersion } from "@/lib/inteligencia/cache";
import { intParam } from "@/lib/inteligencia/api";
import { resolvePeriods } from "@/lib/inteligencia/periods";
import { paginate } from "@/lib/inteligencia/reports/common";
import { replenishReport } from "@/lib/inteligencia/reports/replenish";

/** Pergunta 4. O cálculo inteiro fica no Redis; a tela recebe só a página pedida, já filtrada. */
export async function GET(request: Request) {
  const guard = await requireModule("inteligencia");
  if (guard.response) return guard.response;
  const params = new URL(request.url).searchParams;
  const periods = resolvePeriods(params);
  if ("error" in periods) return Response.json({ error: periods.error }, { status: 400 });
  const target = Math.min(intParam(params, "meta", 4), 12);
  const minimum = Math.min(intParam(params, "minimo", 2), target);
  try {
    const version = await dataVersion();
    const result = await cached(`reposicao:${version}:${periods.from}:${periods.to}:${target}:${minimum}`, 30 * 60, () =>
      replenishReport(periods.from, periods.to, periods.days, target, minimum),
    );
    const store = Number(params.get("loja")) || null;
    const region = params.get("regiao");
    const categories = params.get("categorias")?.split(",").filter(Boolean) ?? [];
    const search = (params.get("busca") ?? "").trim().toUpperCase();
    const keep = (r: { store: { code: number; region: string }; category: string; brand: string }) =>
      (!store || r.store.code === store) &&
      (!region || region === "Todas" || r.store.region === region) &&
      (!categories.length || categories.includes(r.category)) &&
      (!search || r.brand.includes(search));
    const page = intParam(params, "pagina", 1);
    const size = intParam(params, "tamanho", 20);
    if (params.get("tipo") === "sem-venda") {
      const rows = result.noSales.filter(keep);
      return Response.json({ summary: result.summary, page: paginate(rows, page, size) });
    }
    const order = params.get("ordem");
    const rows = result.rows.filter(keep);
    if (order === "compra") rows.sort((a, b) => b.buyValue - a.buyValue);
    else if (order === "cobertura") rows.sort((a, b) => a.coverMonths - b.coverMonths);
    const filtered = {
      groups: rows.length,
      need: rows.reduce((s, r) => s + r.need, 0),
      transferQty: rows.reduce((s, r) => s + r.transferQty, 0),
      buyQty: rows.reduce((s, r) => s + r.buyQty, 0),
      buyValue: rows.reduce((s, r) => s + r.buyValue, 0),
      noSalesGroups: result.noSales.filter(keep).length,
    };
    return Response.json({ summary: result.summary, filtered, page: paginate(rows, page, size) });
  } catch (error) {
    console.error("[reposicao]", error);
    return Response.json({ error: "Não foi possível montar o relatório agora. Tente de novo em instantes." }, { status: 503 });
  }
}
