import { requireModule } from "@/lib/api-auth";
import { liveSnapshot, periodSnapshot } from "@/lib/sales-live/live-db";
import { MAX_PERIOD_DAYS, validPeriod } from "@/lib/sales-live/feed";
import { brDay } from "@/lib/br-time";

/**
 * Retrato das vendas do dia (carga inicial e modo de consulta leve quando o canal ao vivo cai na rede móvel) ou,
 * com ?from=AAAA-MM-DD&to=AAAA-MM-DD, as vendas faturadas do período (Esta semana, Este mês, Personalizado).
 * Com ?network=franquias, as vendas das franquias (banco próprio delas): "hoje" sai pela consulta do período.
 */
export async function GET(request: Request) {
  const guard = await requireModule("vendas");
  if (guard.response) return guard.response;
  const params = new URL(request.url).searchParams;
  const franchise = params.get("network") === "franquias";
  const today = brDay();
  const from = params.get("from") ?? (franchise ? today : null);
  const to = params.get("to") ?? (franchise ? today : null);
  if (from || to) {
    if (!validPeriod(from, to)) return Response.json({ error: `Período inválido: informe início e fim (até ${MAX_PERIOD_DAYS} dias).` }, { status: 400 });
    try {
      return Response.json({ data: await periodSnapshot(from!, to!, franchise ? "franchise" : "own") }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(franchise ? "[vendas-franquias]" : "[vendas-periodo]", message);
      if (franchise && message === "franchise_not_configured") return Response.json({ error: "O banco das franquias ainda não está configurado no servidor." }, { status: 503 });
      return Response.json({ error: franchise ? "Não foi possível consultar as vendas das franquias agora." : "Não foi possível consultar as vendas do VMSET agora." }, { status: 503 });
    }
  }
  const { snapshot, error } = await liveSnapshot();
  if (!snapshot) return Response.json({ error: error ? "Não foi possível consultar as vendas do VMSET agora." : "Carregando as vendas do dia..." }, { status: 503 });
  return Response.json({ data: snapshot }, { headers: { "Cache-Control": "no-store" } });
}
