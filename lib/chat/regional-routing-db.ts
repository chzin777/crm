import "server-only";
import { Prisma, type ChatConversation } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { addSystemMessage, firstActiveQueue } from "@/lib/chat/conversation";
import { effectivePresence } from "@/lib/chat/presence-status";
import { storeErpCode } from "@/lib/stores";
import { phoneVariants } from "@/lib/chat/phone";
import { campaignNames } from "@/lib/chat/campaign-origin";
import {
  REGIONAL_ROUTING_KEY, TOCANTINS_QUEUE_ID, TOCANTINS_QUEUE_NAME, TOCANTINS_RULE,
  dddOf, decideRegion, keepsRegionalQueue, nonRegionalQueue, readRegionRule, regionalTarget,
  type AdReferral, type RegionDecision, type RegionRule,
} from "@/lib/chat/regional-routing";

/** Fila "Vendas Tocantins" sempre existe (id fixo): pronta antes de ter atendentes vinculados. */
export async function ensureTocantinsQueue() {
  await prisma.chatQueue.upsert({
    where: { id: TOCANTINS_QUEUE_ID },
    create: { id: TOCANTINS_QUEUE_ID, name: TOCANTINS_QUEUE_NAME, description: "Clientes e leads do Tocantins (lojas de Palmas, Araguaína, Gurupi, Porto Nacional e Paraíso)", color: "#C4D600", order: 20 },
    update: {},
  });
}

/** Atendentes vinculados à fila e quantos estão Online agora (mesma regra do rodízio). */
export async function queueAvailability(queueId: string) {
  const [queue, members] = await Promise.all([
    queueId ? prisma.chatQueue.findUnique({ where: { id: queueId }, select: { name: true, archivedAt: true } }) : null,
    queueId
      ? prisma.chatQueueMember.findMany({
        where: { queueId, user: { banned: false } },
        select: { user: { select: { chatAgent: { select: { lastSeenAt: true, lastActivityAt: true, paused: true, presenceStatus: true } } } } },
      })
      : [],
  ]);
  return {
    name: queue?.name ?? null,
    active: Boolean(queue && !queue.archivedAt),
    members: members.length,
    online: members.filter((member) => effectivePresence(member.user.chatAgent) === "ONLINE").length,
  };
}

const storeCode = (value: string | null | undefined) => (value ?? "").trim().replace(/^0+(?=\d)/, "");

/** UF de cada código de loja do VMSet ("301" e o número interno do cadastro). */
async function storeStates() {
  const stores = await prisma.store.findMany({ select: { number: true, name: true, state: true } });
  const states = new Map<string, { state: string; name: string }>();
  for (const store of stores) {
    const state = store.state?.trim().toUpperCase();
    if (!state) continue;
    states.set(String(store.number), { state, name: store.name });
    const erp = storeErpCode(store.name);
    if (erp) states.set(erp, { state, name: store.name });
  }
  return states;
}

type Extra = { referral?: AdReferral | null; firstMessage?: string | null; triageText?: string | null; channelId?: string | null; campaignId?: string | null; tags?: string[] };

/** Nome da campanha que o cliente respondeu: a da conversa ou o último disparo para o número nos últimos 7 dias. */
async function campaignNameFor(phone: string, campaignId: string | null | undefined) {
  let id = campaignId ?? null;
  if (!id) {
    const latest = await prisma.campaignMessage.findFirst({
      where: { phone: { in: phoneVariants(phone) }, sentAt: { not: null, gte: new Date(Date.now() - 7 * 24 * 60 * 60_000) } },
      orderBy: { sentAt: "desc" },
      select: { campaignId: true },
    }).catch(() => null);
    id = latest?.campaignId ?? null;
  }
  return id ? (await campaignNames().catch(() => new Map<string, string>())).get(id) ?? null : null;
}

/** Sinais do cadastro e do histórico de compras do contato + anúncio/mensagem, e a decisão da cascata. */
export async function detectRegion(contactId: string, phone: string, extra: Extra, rule: RegionRule): Promise<RegionDecision> {
  const contact = await prisma.contact.findUnique({ where: { id: contactId }, select: { state: true, city: true, store: true, sourceKey: true } });
  const states = rule.useRecurring ? await storeStates() : new Map<string, { state: string; name: string }>();
  const last = rule.useRecurring && contact?.sourceKey
    ? await prisma.$queryRaw<{ store: string | null }[]>`
        SELECT store FROM "VmsetSale" WHERE "sourceKey" = ${contact.sourceKey} AND type = 'Venda' ORDER BY "orderDate" DESC LIMIT 1`.catch(() => [])
    : [];
  const lastStore = states.get(storeCode(last[0]?.store));
  const contactStore = states.get(storeCode(contact?.store));
  return decideRegion({
    lastPurchaseStoreState: lastStore?.state ?? null,
    lastPurchaseStoreName: lastStore?.name ?? null,
    contactStoreState: contactStore?.state ?? null,
    contactState: contact?.state ?? null,
    contactCity: contact?.city ?? null,
    phone,
    referral: extra.referral ?? null,
    firstMessage: extra.firstMessage ?? null,
    triageText: extra.triageText ?? null,
    channelId: extra.channelId ?? null,
    conversationTags: extra.tags ?? [],
    campaignName: rule.campaignTags.length ? await campaignNameFor(phone, extra.campaignId) : null,
  }, rule);
}

export type RegionOutcome = { outcome: "routed" | "fallback" | "other"; decision: RegionDecision; queueName: string | null; message: string };

/**
 * Passo "Rotear por região": marca a conversa da região (etiqueta + nota com o motivo) e a põe na fila da região,
 * ou na fila normal quando a da região não pode atender agora. Conversa com dono, encerrada ou já marcada não muda.
 */
export async function routeByRegion(conversationId: string, rule: RegionRule, extra: Extra, options: { dryRun?: boolean } = {}): Promise<RegionOutcome> {
  const conversation = await prisma.chatConversation.findUnique({ where: { id: conversationId }, select: { id: true, contactId: true, phone: true, queueId: true, assigneeId: true, closedAt: true, tags: true, campaignId: true } });
  if (!conversation) throw new Error("Conversa não encontrada.");
  const tagged = Boolean(rule.tag && conversation.tags.includes(rule.tag));
  // A etiqueta antiga (conversa reaberta) não basta: os sinais do cliente decidem; sem sinal, vale a etiqueta.
  const detected = await detectRegion(conversation.contactId, conversation.phone, { ...extra, campaignId: conversation.campaignId, tags: conversation.tags.filter((tag) => tag !== rule.tag) }, rule);
  const decision = detected.region === null && tagged ? { region: "in" as const, source: null, reason: `Conversa já marcada com ${rule.tag}` } : detected;
  if (decision.region !== "in") {
    // Cliente de fora marcado com a região por engano: tira a etiqueta e, se estiver na fila da região sem dono, devolve à fila normal.
    if (!options.dryRun && decision.region === "out" && !conversation.assigneeId && !conversation.closedAt && (tagged || conversation.queueId === rule.queueId)) {
      const fallback = conversation.queueId === rule.queueId ? rule.fallbackQueueId || (nonRegionalQueue(await activeQueues(), await regionalQueueIds(), null)?.id ?? null) : conversation.queueId;
      const moved = await prisma.chatConversation.updateMany({
        where: { id: conversation.id, assigneeId: null, closedAt: null },
        data: { tags: conversation.tags.filter((tag) => tag !== rule.tag), queueId: fallback },
      });
      if (moved.count) await addSystemMessage(conversation.id, `Roteamento por região: cliente fora de ${rule.name} (${decision.reason}): saiu da região ${rule.name}.`);
    }
    return { outcome: "other", decision, queueName: null, message: `Fora da região ${rule.name}: ${decision.reason}` };
  }

  const availability = await queueAvailability(rule.queueId);
  const fallback = conversation.queueId && conversation.queueId !== rule.queueId ? conversation.queueId : (await firstActiveQueue())?.id ?? null;
  const target = regionalTarget({ rule, queueName: availability.name, queueActive: availability.active, members: availability.members, online: availability.online, fallbackQueueId: fallback });
  const outcome = target.routed ? "routed" : "fallback";
  const message = target.routed
    ? `Cliente de ${rule.name} (${decision.reason}): fila ${availability.name ?? rule.queueId}`
    : `Cliente de ${rule.name} (${decision.reason}), mas ${target.note}: segue na fila normal com a etiqueta ${rule.tag}`;
  const settled = tagged && (!target.routed || conversation.queueId === rule.queueId);
  if (options.dryRun || settled || conversation.assigneeId || conversation.closedAt) return { outcome, decision, queueName: availability.name, message: options.dryRun ? message : `${message} (conversa já marcada, com atendente ou encerrada: nada mudou)` };

  const updated = await prisma.chatConversation.updateMany({
    where: { id: conversation.id, assigneeId: null, closedAt: null },
    data: { tags: [...conversation.tags.filter((tag) => tag !== rule.tag), ...(rule.tag ? [rule.tag] : [])], ...(target.routed ? { queueId: rule.queueId } : {}) },
  });
  if (updated.count) await addSystemMessage(conversation.id, `Roteamento por região: ${message}.`);
  console.log(`[roteamento] ${conversation.id}: ${rule.name} (${decision.source}) -> ${outcome}`);
  return { outcome, decision, queueName: availability.name, message };
}

// ---------------------------------------------------------------- Regras dos fluxos ativos (transbordo e triagem)

let memo: { at: number; active: RegionRule[]; all: RegionRule[] } | null = null;

/** Passos "Rotear por região" dos fluxos ativos e pausados (30 s em memória). */
async function regionRules() {
  if (memo && Date.now() - memo.at < 30_000) return memo;
  const flows = await prisma.automationFlow.findMany({ where: { status: { in: ["active", "paused"] } }, select: { status: true, nodes: true } });
  const rulesOf = (flow: { nodes: unknown }) => (Array.isArray(flow.nodes) ? (flow.nodes as ({ type?: string; data?: { config?: unknown } } | null)[]) : [])
    .filter((node) => node?.type === "route_region")
    .map((node) => readRegionRule(node?.data?.config))
    .filter((rule) => rule.queueId && rule.tag);
  memo = { at: Date.now(), active: flows.filter((flow) => flow.status === "active").flatMap(rulesOf), all: flows.flatMap(rulesOf) };
  return memo;
}

/** Regras dos fluxos ativos (roteamento, transbordo e triagem). */
export async function activeRegionRules(): Promise<RegionRule[]> {
  return (await regionRules()).active;
}

/**
 * Filas regionais (isoladas das outras equipes no /chat): as filas de destino dos passos "Rotear por região" de fluxos
 * ativos ou pausados (pausar o roteamento não abre a fila para as outras equipes). Nada fixo no código.
 */
export async function regionalQueueIds(): Promise<string[]> {
  const rules = await regionRules().then((result) => result.all).catch(() => [] as RegionRule[]);
  return [...new Set(rules.map((rule) => rule.queueId))];
}

/**
 * Transbordo (IA/menu) de conversa marcada com uma região: a fila escolhida vira a da região quando ela pode atender;
 * filas de assunto específico (parâmetro do passo) ou pedido de pessoa pelo nome seguem como escolhidos.
 */
export async function regionalHandoffQueue(conversation: Pick<ChatConversation, "tags"> & Partial<Pick<ChatConversation, "contactId" | "phone" | "campaignId">>, target: { id: string | null; name: string | null; source?: string | null }) {
  const { active: rules, all: allRules } = await regionRules();
  const regional = await regionalQueueIds();
  // Região da conversa: etiqueta ou, sem etiqueta (conversa antiga/reaberta), os sinais do cliente.
  const regionOf = async (rule: RegionRule) => {
    if (conversation.tags.includes(rule.tag)) return "in" as const;
    if (!conversation.contactId || !conversation.phone) return null;
    return (await detectRegion(conversation.contactId, conversation.phone, { tags: conversation.tags, campaignId: conversation.campaignId ?? null }, rule).catch(() => null))?.region ?? null;
  };
  for (const rule of rules) {
    // DDD da região vai para a fila da região em qualquer assunto (Financeiro, Pós-venda...); só a transferência manual da equipe é respeitada.
    const byDdd = rule.useDdd && rule.ddds.includes(dddOf(conversation.phone) ?? "") && target.source !== "staff";
    if (!rule.handoffOverride || target.id === rule.queueId || (!byDdd && !keepsRegionalQueue(target, rule.keepQueues))) continue;
    if ((await regionOf(rule)) !== "in") continue;
    const availability = await queueAvailability(rule.queueId);
    const choice = regionalTarget({ rule, queueActive: availability.active, members: availability.members, online: availability.online, fallbackQueueId: target.id });
    if (choice.routed) return { id: rule.queueId, name: availability.name ?? rule.name, region: rule.name };
  }
  // Fila regional escolhida (IA/menu) para cliente que não é da região: vai para a fila equivalente geral.
  if (target.id && regional.includes(target.id) && target.source !== "staff") {
    const rule = rules.find((item) => item.queueId === target.id) ?? allRules.find((item) => item.queueId === target.id);
    const inside = rule ? (await regionOf(rule)) === "in" : false;
    if (!inside) {
      const queues = await activeQueues();
      const queue = (rule?.fallbackQueueId ? queues.find((item) => item.id === rule.fallbackQueueId && !regional.includes(item.id)) : null) ?? nonRegionalQueue(queues, regional, target.name);
      if (queue) return { id: queue.id, name: queue.name, region: "fora da região" };
    }
  }
  return null;
}

const activeQueues = () => prisma.chatQueue.findMany({ where: { archivedAt: null }, select: { id: true, name: true }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] });

/** Triagem pela IA ligada e região ainda desconhecida: orientação do passo para a IA perguntar a cidade. */
export async function regionTriageFact(conversation: Pick<ChatConversation, "contactId" | "phone" | "tags">): Promise<string | null> {
  const rules = (await activeRegionRules()).filter((rule) => rule.botTriage);
  if (!rules.length || rules.some((rule) => conversation.tags.includes(rule.tag))) return null;
  for (const rule of rules) {
    if ((await detectRegion(conversation.contactId, conversation.phone, {}, rule)).region) return null;
  }
  return rules[0].triagePrompt;
}

/** Resposta do cliente com a triagem ligada ("sou de Palmas", CEP): roteia pela região que ela indicar. */
export async function applyRegionTriage(conversation: Pick<ChatConversation, "id" | "tags" | "assigneeId" | "closedAt">, text: string) {
  if (!text.trim() || conversation.assigneeId || conversation.closedAt) return null;
  const rules = (await activeRegionRules()).filter((rule) => rule.botTriage);
  if (rules.some((rule) => conversation.tags.includes(rule.tag))) return null;
  for (const rule of rules) {
    const result = await routeByRegion(conversation.id, { ...rule, useRecurring: false, useAds: false, useRegistration: false, useDdd: false }, { triageText: text });
    if (result.outcome !== "other") return result;
  }
  return null;
}

// ---------------------------------------------------------------- Fluxo padrão

const SEED_MARKER = "automation-regional-routing-seeded";
let seeded = false;

/**
 * Cria uma única vez o fluxo "Roteamento por região: Tocantins" (Nova conversa no WhatsApp → Rotear por região),
 * com as regras que estavam na tela /filas (v2.1.0). Excluído pelo usuário, não volta.
 */
export async function ensureRegionalFlow() {
  if (seeded) return;
  const marker = await prisma.crmWorkspaceData.findUnique({ where: { key: SEED_MARKER }, select: { key: true } });
  if (!marker) {
    await ensureTocantinsQueue();
    const legacy = (await prisma.crmWorkspaceData.findUnique({ where: { key: REGIONAL_ROUTING_KEY }, select: { value: true } }))?.value as Record<string, unknown> | null;
    const rule = readRegionRule(legacy ?? {}, TOCANTINS_RULE);
    const nodes = [
      { id: "gatilho", type: "trigger_conversation_opened", position: { x: 0, y: 0 }, data: { config: { onlyAds: false } } },
      { id: "regiao", type: "route_region", position: { x: 0, y: 170 }, data: { config: rule } },
    ];
    const edges = [{ id: "gatilho-out-regiao", source: "gatilho", target: "regiao", sourceHandle: null }];
    try {
      await prisma.$transaction([
        prisma.crmWorkspaceData.create({ data: { key: SEED_MARKER, value: { at: new Date().toISOString() } } }),
        prisma.automationFlow.create({
          data: {
            name: "Roteamento por região: Tocantins",
            description: "Cliente do Tocantins (recorrente, lead de anúncio, cadastro ou DDD 63) vai para a fila Vendas Tocantins com a etiqueta Tocantins. Edite o passo para mudar as regras ou duplique o fluxo para outra região.",
            status: legacy?.enabled === false ? "paused" : "active",
            triggerType: "trigger_conversation_opened",
            nodes: nodes as unknown as Prisma.InputJsonValue,
            edges: edges as unknown as Prisma.InputJsonValue,
          },
        }),
      ]);
      memo = null;
    } catch (error) {
      // Outro container (Blue/Green) criou ao mesmo tempo.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
    }
  }
  seeded = true;
}
