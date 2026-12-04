import { prisma } from "@/lib/prisma";
import { getUserAccess, requireApiSession } from "@/lib/api-auth";
import { bulkCampaignId, getBulkJob } from "@/lib/bulk-dispatch";
import { campaignMetrics } from "@/lib/campaign-metrics";
import { BIRTHDAY_DISPATCH_PREFIX } from "@/lib/birthdays";
import { listTemplates } from "@/lib/meta-whatsapp";
import { resolveTemplateCategory } from "@/lib/meta-pricing-shared";
import { forbidUnless } from "@/lib/api-auth";

/** type=bulk&id=<lote> (envio em massa) ou type=campaign&id=<campanha>. */
export async function GET(request: Request) {
  const forbidden = await forbidUnless("metrics/campaign", "GET");
  if (forbidden) return forbidden;
  const user = await requireApiSession();
  if (!user) return Response.json({ error: "Não autenticado." }, { status: 401 });
  const access = await getUserAccess(user.id);
  if (!access) return Response.json({ error: "Sem permissão." }, { status: 403 });

  const url = new URL(request.url);
  const type = url.searchParams.get("type");
  const id = url.searchParams.get("id") ?? "";
  if (!id) return Response.json({ error: "Informe o disparo." }, { status: 400 });

  try {
    if (type === "bulk") {
      // Disparos de aniversário são listados para toda a equipe em /aniversariantes: os resultados seguem a mesma regra.
      const job = (await getBulkJob(id, user.id, access.isAdmin))
        ?? (access.modules.aniversariantes || access.modules.campanhas
          ? await getBulkJob(id, user.id, true).then((found) => (found?.stageName.startsWith(BIRTHDAY_DISPATCH_PREFIX) ? found : null))
          : null);
      if (!job) return Response.json({ error: "Envio não encontrado." }, { status: 404 });
      // Lotes antigos não guardam a categoria do modelo: consulta a Meta (e presume marketing se o modelo sumiu).
      const resolved = resolveTemplateCategory(job.template, job.template && !job.template.category ? await listTemplates().catch(() => []) : []);
      return Response.json({ data: await campaignMetrics(bulkCampaignId(job.id), resolved.category, resolved.assumed) });
    }
    if (type === "campaign") {
      if (!access.modules.campanhas) return Response.json({ error: "Sem permissão para campanhas." }, { status: 403 });
      const row = await prisma.crmWorkspaceData.findUnique({ where: { key: "campaigns" }, select: { value: true } });
      const campaigns = Array.isArray(row?.value) ? (row.value as unknown as { id: string; modelo?: { name: string; language: string; category?: string | null } | null }[]) : [];
      const campaign = campaigns.find((item) => item.id === id);
      if (!campaign) return Response.json({ error: "Campanha não encontrada." }, { status: 404 });
      const resolved = resolveTemplateCategory(campaign.modelo, campaign.modelo ? await listTemplates().catch(() => []) : []);
      return Response.json({ data: await campaignMetrics(id, resolved.category, resolved.assumed) });
    }
    return Response.json({ error: "Tipo inválido." }, { status: 400 });
  } catch (error) {
    console.error("[metrics/campaign] falha ao calcular métricas:", error);
    return Response.json({ error: "Não foi possível calcular as métricas." }, { status: 500 });
  }
}
