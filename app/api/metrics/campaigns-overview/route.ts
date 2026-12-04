import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/api-auth";
import { cachedStale } from "@/lib/cache";
import { bulkCampaignId, listBulkJobs } from "@/lib/bulk-dispatch";
import { campaignMetrics, type ConvertedSale } from "@/lib/campaign-metrics";
import { aggregateCampaigns } from "@/lib/campaign-attribution";
import { listTemplates } from "@/lib/meta-whatsapp";
import { resolveTemplateCategory } from "@/lib/meta-pricing-shared";
import { isBirthdayDispatch } from "@/lib/birthdays";
import { campaignLeaders, type CampaignLeader, type CampaignPerformance } from "@/lib/campaign-leaders";

type Template = { name: string; language: string; category?: string | null } | null | undefined;

export type CampaignsOverview = {
  campaigns: number;
  funnel: { dispatched: number; delivered: number; read: number; replied: number; converted: number };
  revenue: number;
  orders: number;
  cost: number;
  roi: number | null;
  windowDays: number;
  /** Campeã de cada métrica (vendas, faturamento, respostas, leituras, entregas). */
  leaders: CampaignLeader[];
  /** Desempenho por campanha para o comparativo (sem envios individuais nem aniversariantes, como na lista). */
  ranking: CampaignPerformance[];
};

/** Funil e ROI somados de todas as campanhas e envios em massa (vendas do ERP na janela de conversão). */
async function loadOverview(): Promise<CampaignsOverview> {
  const [ids, campaignsRow, bulkJobs, templates] = await Promise.all([
    prisma.campaignMessage.findMany({ distinct: ["campaignId"], select: { campaignId: true } }),
    prisma.crmWorkspaceData.findUnique({ where: { key: "campaigns" }, select: { value: true } }),
    listBulkJobs({ userId: "", all: true }),
    listTemplates().catch(() => []),
  ]);
  const campaigns = Array.isArray(campaignsRow?.value) ? (campaignsRow.value as unknown as { id: string; nome?: string; modelo?: Template }[]) : [];
  // Nome de cada disparo como aparece na lista; individuais e aniversariantes ficam fora do comparativo.
  const rankable = new Map<string, Pick<CampaignPerformance, "name" | "origin">>([
    ...campaigns.map((campaign) => [campaign.id, { name: campaign.nome?.trim() || "Campanha sem nome", origin: "Campanha" as const }] as const),
    ...bulkJobs
      .filter((job) => !job.single && !isBirthdayDispatch(job.stageName))
      .map((job) => [bulkCampaignId(job.id), { name: `Pipeline · Etapa ${job.stageName}${job.retryOf ? " (reenvio)" : ""}`, origin: "Pipeline" as const }] as const),
  ]);
  const ranking: CampaignPerformance[] = [];
  const templateOf = new Map<string, Template>([
    ...campaigns.map((campaign) => [campaign.id, campaign.modelo] as const),
    ...bulkJobs.map((job) => [bulkCampaignId(job.id), job.template] as const),
  ]);
  // Mesma regra do detalhe (/api/metrics/campaign): gravada no envio > modelo na Meta > marketing presumido.
  const categoryOf = (template: Template) => resolveTemplateCategory(template, templates);

  const total: CampaignsOverview = { campaigns: 0, funnel: { dispatched: 0, delivered: 0, read: 0, replied: 0, converted: 0 }, revenue: 0, orders: 0, cost: 0, roi: null, windowDays: 0, leaders: [], ranking };
  // Mesma fonte do detalhe de cada campanha (campaignMetrics, com last-touch): cada pedido pertence a um só disparo,
  // então o total é a soma exata das campanhas; clientes que compraram via dois disparos contam uma vez.
  const attributed: ConvertedSale[][] = [];
  for (const { campaignId } of ids) {
    const resolved = categoryOf(templateOf.get(campaignId));
    const metrics = await campaignMetrics(campaignId, resolved.category, resolved.assumed);
    if (metrics.funnel.dispatched === 0) continue;
    total.campaigns += 1;
    total.funnel.dispatched += metrics.funnel.dispatched;
    total.funnel.delivered += metrics.funnel.delivered;
    total.funnel.read += metrics.funnel.read;
    total.funnel.replied += metrics.funnel.replied;
    total.cost += metrics.cost.real;
    total.windowDays = metrics.windowDays;
    attributed.push(metrics.sales);
    const label = rankable.get(campaignId);
    if (label) {
      ranking.push({
        id: campaignId, ...label,
        dispatched: metrics.funnel.dispatched, delivered: metrics.funnel.delivered, read: metrics.funnel.read, replied: metrics.funnel.replied,
        orders: metrics.orders, revenue: Math.round(metrics.revenue * 100) / 100,
      });
    }
  }
  total.leaders = campaignLeaders(ranking);
  const sales = aggregateCampaigns(attributed);
  total.revenue = sales.revenue;
  total.orders = sales.orders;
  total.funnel.converted = sales.buyers;
  total.cost = Math.round(total.cost * 100) / 100;
  total.roi = total.cost > 0 ? (total.revenue - total.cost) / total.cost : null;
  return total;
}

export async function GET() {
  const guard = await requireModule("campanhas");
  if (guard.response) return guard.response;
  try {
    const data = await cachedStale("campaigns:overview:v3", 120, 3600, loadOverview);
    return Response.json({ data });
  } catch (error) {
    console.error("[metrics/campaigns-overview] falha ao calcular:", error);
    return Response.json({ error: "Não foi possível calcular o resumo dos disparos." }, { status: 500 });
  }
}
