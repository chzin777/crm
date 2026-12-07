import "server-only";
import { Prisma, type ChatConversation } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { addSystemMessage, firstActiveQueue } from "@/lib/chat/conversation";
import { effectivePresence } from "@/lib/chat/presence-status";
import { storeErpCode } from "@/lib/stores";
import {
  DEFAULT_REGIONAL_ROUTING, REGIONAL_ROUTING_KEY, TOCANTINS_QUEUE_ID, TOCANTINS_QUEUE_NAME, TOCANTINS_TAG,
  decideRegion, keepsRegionalQueue, mergeRegionalRouting, regionalTarget,
  type AdReferral, type RegionDecision, type RegionalRoutingSettings,
} from "@/lib/chat/regional-routing";

/** Fila "Vendas Tocantins" sempre existe (id fixo): pronta antes de ter atendentes vinculados. */
export async function ensureTocantinsQueue() {
  await prisma.chatQueue.upsert({
    where: { id: TOCANTINS_QUEUE_ID },
    create: { id: TOCANTINS_QUEUE_ID, name: TOCANTINS_QUEUE_NAME, description: "Clientes e leads do Tocantins (lojas de Palmas, Araguaína, Gurupi, Porto Nacional e Paraíso)", color: "#C4D600", order: 20 },
    update: {},
  });
}

// Lida a cada mensagem recebida: 30 s em memória (a outra cor do blue/green vê a mudança em até 30 s).
let memo: { at: number; value: RegionalRoutingSettings } | null = null;

export async function readRegionalRouting(): Promise<RegionalRoutingSettings> {
  if (memo && Date.now() - memo.at < 30_000) return memo.value;
  const row = await prisma.crmWorkspaceData.findUnique({ where: { key: REGIONAL_ROUTING_KEY }, select: { value: true } });
  const value = mergeRegionalRouting(row?.value ?? DEFAULT_REGIONAL_ROUTING);
  memo = { at: Date.now(), value };
  return value;
}

export async function saveRegionalRouting(settings: RegionalRoutingSettings) {
  const value = mergeRegionalRouting(settings);
  memo = { at: Date.now(), value };
  await prisma.crmWorkspaceData.upsert({
    where: { key: REGIONAL_ROUTING_KEY },
    create: { key: REGIONAL_ROUTING_KEY, value: value as unknown as Prisma.InputJsonValue },
    update: { value: value as unknown as Prisma.InputJsonValue },
  });
  return value;
}

/** Atendentes vinculados à fila e quantos estão Online agora (mesma regra do rodízio). */
export async function queueAvailability(queueId: string) {
  const [queue, members] = await Promise.all([
    prisma.chatQueue.findUnique({ where: { id: queueId }, select: { name: true, archivedAt: true } }),
    prisma.chatQueueMember.findMany({
      where: { queueId, user: { banned: false } },
      select: { user: { select: { chatAgent: { select: { lastSeenAt: true, lastActivityAt: true, paused: true, presenceStatus: true } } } } },
    }),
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

/** Sinais do cadastro e do histórico de compras do contato + anúncio/mensagem, e a decisão da cascata. */
export async function detectRegion(contactId: string, phone: string, extra: { referral?: AdReferral | null; firstMessage?: string | null; triageText?: string | null }, settings: RegionalRoutingSettings): Promise<RegionDecision> {
  const contact = await prisma.contact.findUnique({ where: { id: contactId }, select: { state: true, city: true, store: true, sourceKey: true } });
  const states = await storeStates();
  const last = contact?.sourceKey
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
  }, settings);
}

type RoutableConversation = Pick<ChatConversation, "id" | "contactId" | "phone" | "queueId" | "assigneeId" | "closedAt" | "tags">;

/**
 * Marca a conversa do TO (etiqueta Tocantins + nota com o motivo) e a coloca na fila Vendas Tocantins, ou na fila
 * normal quando a do TO não pode atender agora. Nunca mexe em conversa com dono ou encerrada. Falha aqui não pode
 * perder a mensagem: quem chama ignora o erro.
 */
export async function applyRegionalRouting(conversation: RoutableConversation, extra: { referral?: AdReferral | null; firstMessage?: string | null; triageText?: string | null }) {
  if (conversation.assigneeId || conversation.closedAt || conversation.tags.includes(TOCANTINS_TAG)) return null;
  const settings = await readRegionalRouting();
  if (!settings.enabled) return null;
  if (extra.triageText && !settings.botTriage) return null;
  const decision = await detectRegion(conversation.contactId, conversation.phone, extra, settings);
  if (decision.region !== "TO") return decision;

  await ensureTocantinsQueue();
  const availability = await queueAvailability(settings.queueId);
  const fallback = conversation.queueId && conversation.queueId !== settings.queueId ? conversation.queueId : (await firstActiveQueue())?.id ?? null;
  const target = regionalTarget({ settings, queueActive: availability.active, members: availability.members, online: availability.online, fallbackQueueId: fallback });
  const updated = await prisma.chatConversation.updateMany({
    where: { id: conversation.id, assigneeId: null, closedAt: null },
    data: { tags: [...conversation.tags.filter((tag) => tag !== TOCANTINS_TAG), TOCANTINS_TAG], ...(target.routed ? { queueId: target.queueId } : {}) },
  });
  if (updated.count === 0) return decision;
  await addSystemMessage(
    conversation.id,
    target.routed
      ? `Roteamento regional: cliente do Tocantins (${decision.reason}). Fila ${availability.name ?? TOCANTINS_QUEUE_NAME}.`
      : `Roteamento regional: cliente do Tocantins (${decision.reason}), mas ${target.note}. Segue na fila normal com a etiqueta ${TOCANTINS_TAG}.`,
  );
  console.log(`[roteamento] ${conversation.id}: TO (${decision.source}) -> ${target.routed ? "Vendas Tocantins" : `fila normal (${target.note})`}`);
  return decision;
}

/**
 * Transbordo (IA/menu) de conversa marcada como TO: troca a fila de vendas/geral pela do Tocantins quando ela pode
 * atender; assunto específico ou pedido de pessoa pelo nome segue como escolhido.
 */
export async function regionalHandoffQueue(conversation: Pick<ChatConversation, "tags">, target: { id: string | null; name: string | null; source?: string | null }) {
  if (!conversation.tags.includes(TOCANTINS_TAG) || !keepsRegionalQueue(target)) return null;
  const settings = await readRegionalRouting();
  if (!settings.enabled || target.id === settings.queueId) return null;
  const availability = await queueAvailability(settings.queueId);
  const choice = regionalTarget({ settings, queueActive: availability.active, members: availability.members, online: availability.online, fallbackQueueId: target.id });
  return choice.routed ? { id: settings.queueId, name: availability.name ?? TOCANTINS_QUEUE_NAME } : null;
}

/** Triagem por IA ligada e região ainda desconhecida: orientação para a IA perguntar a cidade (uma vez, com naturalidade). */
export async function regionTriageFact(conversation: Pick<ChatConversation, "contactId" | "phone" | "tags">): Promise<string | null> {
  if (conversation.tags.includes(TOCANTINS_TAG)) return null;
  const settings = await readRegionalRouting();
  if (!settings.enabled || !settings.botTriage) return null;
  const decision = await detectRegion(conversation.contactId, conversation.phone, {}, settings);
  if (decision.region) return null;
  return "TRIAGEM DE REGIÃO: ainda não sabemos de qual cidade o cliente fala. Se ele ainda não disse, pergunte de forma natural e curta em qual cidade ele está (uma vez só, junto da sua resposta), para direcioná-lo à equipe da região. Não pergunte de novo se ele já respondeu.";
}
