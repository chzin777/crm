import "server-only";
import { prisma } from "@/lib/prisma";
import { notifyChatChange } from "@/lib/chat/events";
import { parsePresence, resolveInactivitySeconds, shouldAutoOffline, statusAfterActivity, type PresenceStatus } from "@/lib/chat/presence-status";

/** Configurações de atendimento em /configuracoes (lista "settings" do workspace). */
export type OperatorSettings = { inactivitySeconds: number; signMessagesWithName: boolean };

export async function readOperatorSettings(): Promise<OperatorSettings> {
  const row = await prisma.crmWorkspaceData.findUnique({ where: { key: "settings" }, select: { value: true } });
  const value = (row?.value ?? {}) as { operatorInactivitySeconds?: unknown; operatorAutoAwayMinutes?: unknown; signMessagesWithName?: unknown };
  return { inactivitySeconds: resolveInactivitySeconds(value), signMessagesWithName: value.signMessagesWithName === true };
}

/** Troca manual (ou pelo gestor). `paused` acompanha: só ONLINE recebe novos atendimentos. */
export async function setPresence(userId: string, status: PresenceStatus, options: { auto?: boolean } = {}) {
  const now = new Date();
  const data = { presenceStatus: status, paused: status !== "ONLINE", awayAuto: options.auto === true && status !== "ONLINE" };
  await prisma.chatAgent.upsert({
    where: { userId },
    create: { userId, ...data, ...(options.auto ? {} : { lastActivityAt: now, lastSeenAt: now }) },
    update: { ...data, ...(options.auto ? {} : { lastActivityAt: now, lastSeenAt: now }) },
  });
  notifyChatChange();
}

/**
 * Interação real no CRM (clique, digitação, troca de página). Quem saiu por inatividade volta a Online;
 * Ausente/Offline escolhido pela própria pessoa continua como está.
 */
export async function touchActivity(userId: string, now = new Date()) {
  const agent = await prisma.chatAgent.upsert({
    where: { userId },
    create: { userId, lastActivityAt: now, lastSeenAt: now },
    update: { lastActivityAt: now, lastSeenAt: now },
    select: { presenceStatus: true, awayAuto: true },
  });
  const next = statusAfterActivity(agent);
  if (next !== parsePresence(agent.presenceStatus)) {
    // Condicional: se a pessoa escolheu outro status nesse meio-tempo, nada muda.
    const updated = await prisma.chatAgent.updateMany({ where: { userId, awayAuto: true, presenceStatus: agent.presenceStatus }, data: { presenceStatus: "ONLINE", paused: false, awayAuto: false } });
    if (updated.count > 0) notifyChatChange();
    return { status: "ONLINE" as const, awayAuto: false };
  }
  return { status: next, awayAuto: agent.awayAuto && next !== "ONLINE" };
}

/** Aba do CRM aberta (sem interação): só mantém a conexão; não conta como atividade nem tira de Offline. */
export async function touchSeen(userId: string, now = new Date()) {
  const agent = await prisma.chatAgent.upsert({
    where: { userId },
    create: { userId, lastSeenAt: now, lastActivityAt: now },
    update: { lastSeenAt: now },
    select: { presenceStatus: true, awayAuto: true },
  });
  const status = parsePresence(agent.presenceStatus);
  return { status, awayAuto: agent.awayAuto && status !== "ONLINE" };
}

/**
 * Varredura (a cada 20 s no processo e no relógio do chat): Online sem interação além do limite de /configuracoes
 * vai para Offline automático, sai do rodízio na hora e as telas abertas recebem a mudança pelo stream do /chat.
 */
export async function autoOfflineInactive(now = new Date()) {
  const { inactivitySeconds } = await readOperatorSettings();
  if (inactivitySeconds <= 0) return 0;
  const candidates = await prisma.chatAgent.findMany({
    where: {
      lastActivityAt: { lt: new Date(now.getTime() - inactivitySeconds * 1000) },
      OR: [{ presenceStatus: "ONLINE" }, { presenceStatus: "AWAY", awayAuto: true }],
    },
    select: { userId: true, presenceStatus: true, awayAuto: true, lastActivityAt: true },
  });
  let changed = 0;
  for (const agent of candidates) {
    if (!shouldAutoOffline(agent, inactivitySeconds, now.getTime())) continue;
    // Condicional: interação ou troca manual no meio da varredura vence.
    const updated = await prisma.chatAgent.updateMany({
      where: { userId: agent.userId, presenceStatus: agent.presenceStatus, lastActivityAt: agent.lastActivityAt },
      data: { presenceStatus: "OFFLINE", paused: true, awayAuto: true },
    });
    changed += updated.count;
  }
  if (changed > 0) {
    console.log(`[presence] ${changed} operador(es) em Offline por ${inactivitySeconds} s sem atividade`);
    notifyChatChange();
  }
  return changed;
}
