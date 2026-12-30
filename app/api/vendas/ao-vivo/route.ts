import { requireModule } from "@/lib/api-auth";
import { salesStoreScope } from "@/lib/app-sales";
import { liveSnapshot, periodSnapshot } from "@/lib/sales-live/live-db";
import { MAX_PERIOD_DAYS, validPeriod } from "@/lib/sales-live/feed";
import { scopeSnapshot } from "@/lib/sales-live/scope";
import { brDay } from "@/lib/br-time";
import { ecommerceSnapshot } from "@/lib/sales-live/ecommerce";

/**
 * Retrato das vendas do dia (carga inicial e modo de consulta leve quando o canal ao vivo cai na rede móvel) ou,
 * com ?from=AAAA-MM-DD&to=AAAA-MM-DD, as vendas faturadas do período (Esta semana, Este mês, Personalizado).
 * Com ?network=franquias, as vendas das franquias (banco próprio delas): "hoje" sai pela consulta do período.
 * Com ?network=ecommerce, as vendas pagas da loja online (pedidos que o site manda ao CRM), também por consulta.
 */
export async function GET(request: Request) {
  const guard = await requireModule("vendas");
  if (guard.response) return guard.response;
  const stores = await salesStoreScope(guard.user.id);
  const params = new URL(request.url).searchParams;
  const franchise = params.get("network") === "franquias";
  const ecommerce = params.get("network") === "ecommerce";
  // Gerente de loja não tem franquias nem loja online: essas visões mostrariam vendas fora das lojas dele.
  if (stores !== null && (franchise || ecommerce)) {
    return Response.json({ error: "Sua visão é restrita às suas lojas." }, { status: 403 });
  }
  const today = brDay();
  const from = params.get("from") ?? (franchise || ecommerce ? today : null);
  const to = params.get("to") ?? (franchise || ecommerce ? today : null);
  if (from || to) {
    if (!validPeriod(from, to)) return Response.json({ error: `Período inválido: informe início e fim (até ${MAX_PERIOD_DAYS} dias).` }, { status: 400 });
    if (ecommerce) {
      try {
        return Response.json({ data: await ecommerceSnapshot(from!, to!) }, { headers: { "Cache-Control": "no-store" } });
      } catch (error) {
        console.error("[vendas-ecommerce]", error instanceof Error ? error.message : error);
        return Response.json({ error: "Não foi possível consultar as vendas da loja online agora." }, { status: 503 });
      }
    }
    try {
      const snapshot = await periodSnapshot(from!, to!, franchise ? "franchise" : "own");
      return Response.json({ data: scopeSnapshot(snapshot, stores) }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(franchise ? "[vendas-franquias]" : "[vendas-periodo]", message);
      if (franchise && message === "franchise_not_configured") return Response.json({ error: "O banco das franquias ainda não está configurado no servidor." }, { status: 503 });
      return Response.json({ error: franchise ? "Não foi possível consultar as vendas das franquias agora." : "Não foi possível consultar as vendas do VMSET agora." }, { status: 503 });
    }
  }
  const { snapshot, error } = await liveSnapshot();
  if (!snapshot) return Response.json({ error: error ? "Não foi possível consultar as vendas do VMSET agora." : "Carregando as vendas do dia..." }, { status: 503 });
  return Response.json({ data: scopeSnapshot(snapshot, stores) }, { headers: { "Cache-Control": "no-store" } });
}
