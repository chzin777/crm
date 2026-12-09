import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/api-auth";
import { cachedStale } from "@/lib/cache";
import { bulkCampaignId, listBulkJobs } from "@/lib/bulk-dispatch";
import { campaignMetrics } from "@/lib/campaign-metrics";
import { listTemplates } from "@/lib/meta-whatsapp";
import { resolveTemplateCategory } from "@/lib/meta-pricing-shared";
import { isBirthdayDispatch } from "@/lib/birthdays";
import { buildOverview, parsePeriod, type CampaignSnapshot } from "@/lib/campaign-overview";
import type { CampaignPerformance } from "@/lib/campaign-leaders";

export type { CampaignsOverview } from "@/lib/campaign-overview";

type Template = { name: string; language: string; category?: string | null } | null | undefined;

/**
 * Funil, gasto e vendas do ERP de cada disparo (campanhas e envios em massa), calculados uma vez e guardados:
 * os períodos (30 dias, 90 dias, tudo) e a comparação com o período anterior saem do mesmo retrato.
 */
async function loadSnapshots(): Promise<CampaignSnapshot[]> {
  const [firstSends, campaignsRow, bulkJobs, templates] = await Promise.all([
    prisma.campaignMessage.groupBy({ by: ["campaignId"], _min: { sentAt: true } }),
    prisma.crmWorkspaceData.findUnique({ where: { key: "campaigns" }, select: { value: true } }),
    listBulkJobs({ userId: "", all: true }),
    listTemplates().catch(() => []),
  ]);
  const campaigns = Array.isArray(campaignsRow?.value) ? (campaignsRow.value as unknown as { id: string; nome?: string; modelo?: Template }[]) : [];
  // Nome de cada disparo como aparece na lista; individuais e aniversariantes ficam fora do comparativo.
  const rankable = new Map<string, Pick<CampaignPerformance, "name" | "origin">>([
    ...campaigns.map((campaign) => [campaign.id, { name: campaign.nome?.trim() || "Campanha sem nome", origin: "Campanha" as const }] as const),
    ...bulkJobs
      .filter((job) => !job.single && !job.campaignId && !isBirthdayDispatch(job.stageName))
      .map((job) => [bulkCampaignId(job.id), { name: `Pipeline · Etapa ${job.stageName}${job.retryOf ? " (reenvio)" : ""}`, origin: "Pipeline" as const }] as const),
  ]);
  const templateOf = new Map<string, Template>([
    ...campaigns.map((campaign) => [campaign.id, campaign.modelo] as const),
    ...bulkJobs.map((job) => [bulkCampaignId(job.id), job.template] as const),
  ]);
  // Mesma regra do detalhe (/api/metrics/campaign): gravada no envio > modelo na Meta > marketing presumido.
  const categoryOf = (template: Template) => resolveTemplateCategory(template, templates);

  // Mesma fonte do detalhe de cada campanha (campaignMetrics, com last-touch): cada pedido pertence a um só disparo.
  const snapshots: CampaignSnapshot[] = [];
  for (const { campaignId, _min } of firstSends) {
    const resolved = categoryOf(templateOf.get(campaignId));
    const metrics = await campaignMetrics(campaignId, resolved.category, resolved.assumed);
    if (metrics.funnel.dispatched === 0) continue;
    snapshots.push({
      id: campaignId,
      label: rankable.get(campaignId) ?? null,
      firstSentAt: _min.sentAt ? _min.sentAt.toISOString() : null,
      dispatched: metrics.funnel.dispatched,
      delivered: metrics.funnel.delivered,
      read: metrics.funnel.read,
      replied: metrics.funnel.replied,
      cost: metrics.cost.real,
      orders: metrics.orders,
      revenue: metrics.revenue,
      windowDays: metrics.windowDays,
      sales: metrics.sales.map((sale) => ({ buyerKey: sale.buyerKey, orderKey: sale.orderKey, valor: sale.valor })),
    });
  }
  return snapshots;
}

export async function GET(request: Request) {
  const guard = await requireModule("campanhas");
  if (guard.response) return guard.response;
  try {
    const snapshots = await cachedStale("campaigns:snapshots:v1", 120, 3600, loadSnapshots);
    const period = parsePeriod(new URL(request.url).searchParams.get("period"));
    return Response.json({ data: buildOverview(snapshots, period) });
  } catch (error) {
    console.error("[metrics/campaigns-overview] falha ao calcular:", error);
    return Response.json({ error: "Não foi possível calcular o resumo dos disparos." }, { status: 500 });
  }
}
