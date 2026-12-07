import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireChatActor } from "@/lib/chat/access";
import { readRegionRule } from "@/lib/chat/regional-routing";
import { ensureRegionalFlow, queueAvailability } from "@/lib/chat/regional-routing-db";

/**
 * Roteamento por região em /filas: resumo dos passos "Rotear por região" das automações (as regras são editadas no
 * fluxo, em /automacoes) e a situação de cada fila de região (atendentes vinculados e online).
 */
export async function GET() {
  const guard = await requireChatActor(undefined, ["filas"]);
  if (guard.response) return guard.response;
  await ensureRegionalFlow();
  const flows = await prisma.automationFlow.findMany({ where: { status: { in: ["active", "paused", "draft"] } }, select: { id: true, name: true, status: true, nodes: true }, orderBy: { updatedAt: "desc" } });
  const regions = [];
  for (const flow of flows) {
    const nodes = Array.isArray(flow.nodes) ? (flow.nodes as { id?: string; type?: string; data?: { config?: unknown } }[]) : [];
    for (const node of nodes.filter((item) => item?.type === "route_region")) {
      const rule = readRegionRule(node.data?.config);
      regions.push({
        flowId: flow.id, flowName: flow.name, status: flow.status, nodeId: node.id ?? null,
        name: rule.name, uf: rule.uf, tag: rule.tag, cities: rule.cities.length, ddds: rule.ddds, cepFrom: rule.cepFrom, cepTo: rule.cepTo, adIds: rule.adIds.length,
        signals: { recurring: rule.useRecurring, ads: rule.useAds, registration: rule.useRegistration, ddd: rule.useDdd },
        botTriage: rule.botTriage, fallbackWhenOffline: rule.fallbackWhenOffline, handoffOverride: rule.handoffOverride,
        queue: { id: rule.queueId, ...(await queueAvailability(rule.queueId)) },
      });
    }
  }
  return NextResponse.json({ data: regions });
}
