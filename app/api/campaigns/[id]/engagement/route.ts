import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/api-auth";
import { cached } from "@/lib/cache";
import { engagementByHour, type EngagementRow } from "@/lib/campaign-engagement";

/**
 * Leituras e respostas por hora do dia (Brasília) e tempo até a leitura/resposta, para escolher o melhor horário
 * do próximo disparo. `id` é o da campanha ou `bulk:<lote>`.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = await requireModule("campanhas");
  if (guard.response) return guard.response;
  const { id } = await context.params;
  const data = await cached(`campaigns:engagement:${id}`, 120, async () => {
    const rows = await prisma.$queryRaw<EngagementRow[]>`
      SELECT 'read' AS kind, extract(hour FROM ("readAt" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo'))::int AS hour, count(*)::int AS total,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM "readAt" - "sentAt") / 60)::float8 AS "medianMinutes"
      FROM "CampaignMessage" WHERE "campaignId" = ${id} AND "readAt" IS NOT NULL AND "sentAt" IS NOT NULL AND "readAt" >= "sentAt"
      GROUP BY ROLLUP (2)
      UNION ALL
      SELECT 'replied' AS kind, extract(hour FROM ("repliedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo'))::int AS hour, count(*)::int AS total,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM "repliedAt" - "sentAt") / 60)::float8 AS "medianMinutes"
      FROM "CampaignMessage" WHERE "campaignId" = ${id} AND "repliedAt" IS NOT NULL AND "sentAt" IS NOT NULL AND "repliedAt" >= "sentAt"
      GROUP BY ROLLUP (2)`;
    return engagementByHour(rows);
  });
  return Response.json({ data });
}
