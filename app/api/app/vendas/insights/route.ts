import { requireApiSession } from "@/lib/api-auth";
import { loadViewer } from "@/lib/app-sales";
import { insightsForViewer } from "@/lib/app-insights";

/**
 * Painéis de ação do app: vendedor (reativar, receitas vencendo, orçamentos parados, aniversariantes) e
 * gerente/admin (comparativo do mês, atendimento, funil e mix). ?month=AAAA-MM&store=N (gerente/admin).
 */
export async function GET(request: Request) {
  const user = await requireApiSession();
  if (!user) return Response.json({ error: "Não autenticado." }, { status: 401 });
  const viewer = await loadViewer(user.id);
  if (!viewer) return Response.json({ error: "Usuário sem acesso." }, { status: 403 });
  const params = new URL(request.url).searchParams;
  try {
    return Response.json({ data: await insightsForViewer(viewer, params.get("month"), params.get("store")) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[app/vendas/insights]", error);
    return Response.json({ error: "Não foi possível carregar os indicadores agora." }, { status: 500 });
  }
}
