import "server-only";
import { getUserAccess, requireApiSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { resolveChatCapabilities, type ChatCapabilities, type ChatCapability, type ModuleKey } from "@/lib/permissions";
import type { Prisma } from "@/generated/prisma/client";
import { chatScopeRule } from "@/lib/chat/regional-routing";
import { regionalQueueIds } from "@/lib/chat/regional-routing-db";

export type ChatActor = {
  id: string;
  name: string;
  isAdmin: boolean;
  capabilities: ChatCapabilities;
  queueIds: string[];
  /** Filas regionais (passos "Rotear por região" + Vendas Tocantins): isoladas das outras equipes. */
  regionalQueueIds: string[];
};

type ActorGuard = { actor: ChatActor; response?: undefined } | { actor?: undefined; response: Response };

export const chatError = (error: string, status: number, extra: Record<string, unknown> = {}) =>
  Response.json({ error, ...extra }, { status });

export const conversationNotFound = () => chatError("Conversa não encontrada.", 404);

/** Exige sessão, acesso ao módulo e, quando informada, a capacidade. */
export async function requireChatActor(capability?: ChatCapability, modules: ModuleKey[] = ["chat"]): Promise<ActorGuard> {
  const user = await requireApiSession();
  if (!user) return { response: chatError("Não autenticado.", 401) };
  const access = await getUserAccess(user.id);
  if (!access || !modules.some((module) => access.modules[module])) {
    return { response: chatError("Sem permissão para esta ação.", 403) };
  }
  const record = await prisma.user.findUnique({
    where: { id: user.id },
    select: { name: true, role: true, roleRef: { select: { permissions: true } }, chatQueues: { select: { queueId: true } } },
  });
  if (!record) return { response: chatError("Sem permissão para esta ação.", 403) };
  const capabilities = resolveChatCapabilities(record.role, record.roleRef?.permissions);
  if (capability && !capabilities[capability]) return { response: chatError("Sem permissão para esta ação.", 403) };
  return {
    actor: {
      id: user.id,
      name: record.name,
      isAdmin: access.isAdmin,
      capabilities,
      queueIds: record.chatQueues.map((item) => item.queueId),
      regionalQueueIds: await regionalQueueIds(),
    },
  };
}

export function scopeWhere(actor: ChatActor): Prisma.ChatConversationWhereInput {
  const rule = chatScopeRule({ isAdmin: actor.isAdmin, viewAll: actor.capabilities["chat.viewAll"], queueIds: actor.queueIds }, actor.regionalQueueIds);
  if (rule.mode === "all") return {};
  if (rule.mode === "own") {
    // Vendedor (sem "Ver todas as conversas"): as dele e as da fila ainda sem atendente, nunca as de outro vendedor.
    return { OR: [{ assigneeId: actor.id }, rule.team ? { queueId: { in: actor.queueIds } } : { queueId: { in: actor.queueIds }, assigneeId: null }] };
  }
  // queueId nulo precisa entrar explícito: NOT IN com NULL no SQL descartaria a conversa.
  return { OR: [{ assigneeId: actor.id }, { queueId: null }, { queueId: { notIn: rule.blockedQueueIds } }] };
}

/** Conversa fora do escopo volta como inexistente, para não revelar que ela existe. */
export function findScopedConversation(actor: ChatActor, id: string) {
  return prisma.chatConversation.findFirst({ where: { AND: [{ id }, scopeWhere(actor)] } });
}
