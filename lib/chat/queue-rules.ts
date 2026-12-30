/**
 * Regras da fila humana × atendimento da IA (sem banco: testável e usado pelo relógio e pelo agente).
 *
 * - Enquanto a IA atende, a conversa fica com status "bot" e menuState.aiActive = true: fora da fila humana
 *   (não conta posição, não entra nos alertas de espera).
 * - No transbordo (ou quando a IA deixa de poder atender), volta para "waiting" a partir daquele momento,
 *   na fila de destino, e só então passa a ocupar posição (visível só para a equipe).
 */

type StateLike = { aiActive?: boolean; notifiedPosition?: number | null };

const stateOf = (raw: unknown): StateLike => (raw && typeof raw === "object" ? (raw as StateLike) : {});

/** Conversa sob atendimento ativo da IA (sem transbordo executado). */
export function isAiHandling(conversation: { status: string; assigneeId?: string | null; menuState: unknown }) {
  return !conversation.assigneeId && stateOf(conversation.menuState).aiActive === true && conversation.status !== "waiting";
}

/** Dados gravados quando a IA assume: sai da fila humana (posição e espera zeradas). */
export function aiTakeoverPatch() {
  return { status: "bot" as const, waitingSince: null };
}

/** Dados gravados no transbordo: entra na fila de destino agora, como qualquer cliente que acabou de chegar. */
export function handoffPatch(queueId: string | null, now: Date) {
  return { status: "waiting" as const, waitingSince: now, queueId };
}

/** Modo de distribuição da fila: atendentes pegam da fila (manual) ou rodízio 1 a 1 automático. */
export type QueueDistribution = "manual" | "round_robin";
export const QUEUE_DISTRIBUTIONS: QueueDistribution[] = ["manual", "round_robin"];

/** Rodízio 1 a 1; com prioridade por loja, primeiro os atendentes da loja do cliente e, sem nenhum livre, todos. */
export function pickRoundRobin<T extends { store?: string | null; stores?: string[] }>(pool: T[], cursor: number, customerStore: string | null, storePriority: boolean) {
  const local = storePriority && customerStore ? pool.filter((item) => item.store === customerStore || (item.stores ?? []).includes(customerStore)) : [];
  const candidates = local.length > 0 ? local : pool;
  if (candidates.length === 0) return null;
  return { pick: candidates[cursor % candidates.length], byStore: local.length > 0 };
}

/**
 * Rodízio de leads de CAMPANHA entre as lojas: reparte igual entre as lojas dos atendentes livres, sem favorecer a
 * loja do cliente — assim uma campanha com público concentrado numa loja não joga quase todos os leads nela. Gira as
 * lojas pelo cursor da fila e, dentro da loja da vez, pega o atendente menos carregado. A loja do atendente é a loja
 * principal (`store`) ou a primeira das `stores`.
 */
export function pickAcrossStores<T extends { store?: string | null; stores?: string[]; load: number }>(pool: T[], cursor: number) {
  const storeOf = (member: T) => member.store ?? member.stores?.[0] ?? "";
  const stores = [...new Set(pool.map(storeOf))].sort();
  if (stores.length === 0) return null;
  const store = stores[cursor % stores.length];
  const inStore = pool.filter((member) => storeOf(member) === store);
  const pick = inStore.reduce((best, member) => (member.load < best.load ? member : best), inStore[0]);
  return { pick, byStore: false, acrossStores: true as const };
}

export type QueueRow = {
  id: string;
  status: string;
  queueId: string | null;
  queueName: string | null;
  assigneeId: string | null;
  closedAt: Date | null;
  waitingSince: Date | null;
  lastInboundAt: Date | null;
  menuState: unknown;
};

export type PositionUpdate = { id: string; position: number; positionSince: string };

/**
 * Posições da fila humana (uso interno: /filas e destaque 1º/2º/3º no /chat). Só conta quem espera uma pessoa:
 * status "waiting", sem dono, aberta, com fila e fora do atendimento da IA. A fila é 100% interna e silenciosa:
 * o cliente nunca recebe mensagem sobre posição ou avanço.
 */
export function planQueuePositions(rows: QueueRow[], options: { now: Date }): PositionUpdate[] {
  const waiting = rows
    .filter((row) => row.status === "waiting" && !row.closedAt && !row.assigneeId && row.queueId && row.waitingSince && !isAiHandling(row))
    .sort((a, b) => a.waitingSince!.getTime() - b.waitingSince!.getTime());
  const counters = new Map<string, number>();
  const updates: PositionUpdate[] = [];
  for (const row of waiting) {
    const position = (counters.get(row.queueId!) ?? 0) + 1;
    counters.set(row.queueId!, position);
    const last = stateOf(row.menuState).notifiedPosition ?? null;
    if (last === position) continue;
    updates.push({ id: row.id, position, positionSince: last === null ? row.waitingSince!.toISOString() : options.now.toISOString() });
  }
  return updates;
}

/**
 * Como a IA atua numa conversa:
 * - "exclusive": a IA atende sozinha (ainda sem transbordo);
 * - "queued": já transferida e aguardando na fila, sem atendente humano: a IA continua ajudando (espera assistida),
 *   sem transferir de novo e sem tirar a conversa da fila;
 * - "paused": humano assumiu (atendente atribuído ou em atendimento), atendente já escreveu ao cliente depois do
 *   transbordo, IA pausada pelo operador ou conversa encerrada: a IA fica em silêncio.
 */
export type AiConversationMode = "exclusive" | "queued" | "paused";

export function aiConversationMode(
  conversation: { status: string; assigneeId: string | null; closedAt: Date | null; menuState?: unknown },
  flags: { handedOff: boolean; humanReplied: boolean },
): AiConversationMode {
  if (conversation.closedAt || conversation.assigneeId || conversation.status === "in_progress") return "paused";
  if (flags.humanReplied || (stateOf(conversation.menuState) as { aiPaused?: boolean }).aiPaused === true) return "paused";
  if (!flags.handedOff) return "exclusive";
  // Transbordo feito (pedido do cliente, assunto ou limite de respostas): a partir daqui o atendimento é só do humano.
  // A espera assistida ("queued") foi desligada: a IA não responde mais nenhuma mensagem depois do transbordo.
  return "paused";
}
