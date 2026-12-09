import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireChatActor } from "@/lib/chat/access";
import { REGION_RULE_DEFAULTS, readRegionRule } from "@/lib/chat/regional-routing";
import { ensureRegionalFlow, queueAvailability } from "@/lib/chat/regional-routing-db";

/**
 * Roteamento por região em /filas: resumo dos passos "Rotear por região" das automações (as regras são editadas no
 * fluxo, em /automacoes) e a situação de cada fila de região (atendentes vinculados e online).
 */
export async function GET() {
  const guard = await requireChatActor(undefined, ["filas"]);
  if (guard.response) return guard.response;
  await ensureRegionalFlow();
  const [flows, queues] = await Promise.all([
    prisma.automationFlow.findMany({ where: { status: { in: ["active", "paused", "draft"] } }, select: { id: true, name: true, status: true, nodes: true }, orderBy: { updatedAt: "desc" } }),
    prisma.chatQueue.findMany({ select: { id: true, name: true } }),
  ]);
  const queueName = new Map(queues.map((queue) => [queue.id, queue.name]));
  const regions = [];
  for (const flow of flows) {
    const nodes = Array.isArray(flow.nodes) ? (flow.nodes as { id?: string; type?: string; data?: { config?: unknown } }[]) : [];
    for (const node of nodes.filter((item) => item?.type === "route_region")) {
      const rule = readRegionRule(node.data?.config);
      regions.push({
        flowId: flow.id, flowName: flow.name, status: flow.status, nodeId: node.id ?? null,
        name: rule.name, ufs: rule.ufs, tag: rule.tag, cities: rule.cities.length, ddds: rule.ddds, cepRanges: rule.cepRanges, adIds: rule.adIds.length,
        channelIds: rule.channelIds, campaignTags: rule.campaignTags,
        fallbackQueue: rule.fallbackQueueId ? queueName.get(rule.fallbackQueueId) ?? "(fila não encontrada)" : null,
        signals: { recurring: rule.useRecurring, ads: rule.useAds, registration: rule.useRegistration, ddd: rule.useDdd },
        botTriage: rule.botTriage, fallbackWhenOffline: rule.fallbackWhenOffline, handoffOverride: rule.handoffOverride,
        queue: { id: rule.queueId, ...(await queueAvailability(rule.queueId)) },
      });
    }
  }
  return NextResponse.json({ data: regions });
}

/** Nova região: fluxo em rascunho (Nova conversa no WhatsApp → Rotear por região) para preencher os parâmetros em /automacoes. */
export async function POST() {
  const guard = await requireChatActor("chat.queues", ["filas"]);
  if (guard.response) return guard.response;
  const nodes = [
    { id: "gatilho", type: "trigger_conversation_opened", position: { x: 0, y: 0 }, data: { config: { onlyAds: false } } },
    { id: "regiao", type: "route_region", position: { x: 0, y: 170 }, data: { config: { ...REGION_RULE_DEFAULTS } } },
  ];
  const flow = await prisma.automationFlow.create({
    data: {
      name: "Roteamento por região: nova região",
      description: "Preencha o passo Rotear por região (UFs, DDDs, faixas de CEP, canais, campanhas, fila e fallback) e ative o fluxo.",
      status: "draft",
      triggerType: "trigger_conversation_opened",
      nodes: nodes as unknown as Prisma.InputJsonValue,
      edges: [{ id: "gatilho-out-regiao", source: "gatilho", target: "regiao", sourceHandle: null }] as unknown as Prisma.InputJsonValue,
    },
    select: { id: true },
  });
  return NextResponse.json({ flowId: flow.id }, { status: 201 });
}
