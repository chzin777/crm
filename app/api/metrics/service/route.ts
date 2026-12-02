import { getUserAccess, requireModule } from "@/lib/api-auth";
import { getServiceMetrics, getServiceMetricsOptions, type PeriodPreset } from "@/lib/service-metrics";

const PRESETS: PeriodPreset[] = ["today", "7d", "30d", "month", "custom"];

/** Métricas de atendimento (TME, TMA, TMR, volume, NPS, ranking, termos e regiões) com filtros de período, fila e atendente. */
export async function GET(request: Request) {
  const guard = await requireModule("metricas");
  if (guard.response) return guard.response;
  const url = new URL(request.url);
  const preset = (PRESETS.find((item) => item === url.searchParams.get("preset")) ?? "7d") as PeriodPreset;
  // Visão Atendente (/permissoes): a consulta fica presa ao próprio usuário, qualquer que seja o filtro pedido.
  const manager = (await getUserAccess(guard.user.id))?.permissions["metricas.visaoGeral"] === true;
  const requested = url.searchParams.get("assigneeId") || undefined;
  if (!manager && requested && requested !== guard.user.id) {
    return Response.json({ error: "Sua visão de métricas mostra só os seus atendimentos." }, { status: 403 });
  }
  try {
    const [metrics, options] = await Promise.all([
      getServiceMetrics({
        preset,
        start: url.searchParams.get("start") || undefined,
        end: url.searchParams.get("end") || undefined,
        queueId: url.searchParams.get("queueId") || undefined,
        assigneeId: manager ? requested : guard.user.id,
      }),
      getServiceMetricsOptions(),
    ]);
    const scopedOptions = manager ? options : { ...options, operators: [{ id: guard.user.id, name: guard.user.name }] };
    return Response.json(
      { data: metrics, options: scopedOptions, view: manager ? "manager" : "attendant", me: { id: guard.user.id, name: guard.user.name } },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("[metrics/service] falha ao calcular métricas:", error);
    return Response.json({ error: "Não foi possível calcular as métricas de atendimento." }, { status: 500 });
  }
}
