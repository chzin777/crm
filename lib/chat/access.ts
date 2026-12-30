import "server-only";
import { getUserAccess, requireApiSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { isAdminCargo, resolveChatCapabilities, type ChatCapabilities, type ChatCapability, type ModuleKey } from "@/lib/permissions";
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
  /** Cargo Admin: vê todas as filas no /chat (inclusive as regionais), sem os demais poderes do administrador. */
  allQueues?: boolean;
  /** Lojas vinculadas (Usuários). Com ENFORCE_STORE_SCOPE, o atendente só vê as conversas das lojas dele. */
  stores: number[];
  /** Canais liberados: WhatsApp pela tela Atendimento, Instagram pela tela Instagram. Sem ele, todos. */
  channels?: ChatChannel[];
};

export type ChatChannel = "whatsapp" | "instagram";

/** Regra de visão do atendente: administrador ou cargo Admin vê todas as filas. */
export const actorScopeRule = (actor: ChatActor) =>
  chatScopeRule({ isAdmin: actor.isAdmin || actor.allQueues === true, viewAll: actor.capabilities["chat.viewAll"], queueIds: actor.queueIds }, actor.regionalQueueIds);

type ActorGuard = { actor: ChatActor; response?: undefined } | { actor?: undefined; response: Response };

export const chatError = (error: string, status: number, extra: Record<string, unknown> = {}) =>
  Response.json({ error, ...extra }, { status });

export const conversationNotFound = () => chatError("Conversa não encontrada.", 404);

/** Exige sessão, acesso ao módulo e, quando informada, a capacidade. */
export async function requireChatActor(capability?: ChatCapability, modules: ModuleKey[] = ["chat", "instagram"]): Promise<ActorGuard> {
  const user = await requireApiSession();
  if (!user) return { response: chatError("Não autenticado.", 401) };
  const access = await getUserAccess(user.id);
  const granted = access ? modules.filter((module) => access.modules[module]) : [];
  if (!access || !granted.length) {
    return { response: chatError("Sem permissão para esta ação.", 403) };
  }
  const record = await prisma.user.findUnique({
    where: { id: user.id },
    select: { name: true, role: true, roleRef: { select: { name: true, permissions: true } }, chatQueues: { select: { queueId: true } }, chatAgent: { select: { stores: true } } },
  });
  if (!record) return { response: chatError("Sem permissão para esta ação.", 403) };
  const capabilities = resolveChatCapabilities(record.role, record.roleRef?.permissions);
  if (capability && !capabilities[capability]) return { response: chatError("Sem permissão para esta ação.", 403) };
  const stores = (record.chatAgent?.stores ?? [])
    .map((value) => Number.parseInt(String(value ?? "").trim(), 10))
    .filter((value) => Number.isFinite(value));
  return {
    actor: {
      id: user.id,
      name: record.name,
      isAdmin: access.isAdmin,
      capabilities,
      queueIds: record.chatQueues.map((item) => item.queueId),
      regionalQueueIds: await regionalQueueIds(),
      allQueues: isAdminCargo(record.roleRef?.name),
      stores,
      channels: [...(granted.some((module) => module !== "instagram") ? ["whatsapp" as const] : []), ...(access.modules.instagram ? ["instagram" as const] : [])],
    },
  };
}

/**
 * Isolamento por loja (só na ZEISS, via ENFORCE_STORE_SCOPE): atendente vinculado a loja(s) vê apenas as conversas de
 * clientes dessas lojas (ou atribuídas a ele). Quem não tem loja (central/triagem), cargo Admin ou administrador vê
 * tudo — assim ninguém fica sem as conversas sem loja definida. Fora da ZEISS a variável não existe e nada muda.
 */
function storeScopeWhere(actor: ChatActor): Prisma.ChatConversationWhereInput | null {
  if (process.env.ENFORCE_STORE_SCOPE !== "1") return null;
  if (actor.isAdmin || actor.allQueues || !actor.stores.length) return null;
  const codes = [...new Set(actor.stores.flatMap((store) => [String(store), String(store).padStart(2, "0"), String(store).padStart(3, "0"), String(store).padStart(4, "0")]))];
  // Vê as conversas das lojas dele, mais as atribuídas a ele e as das filas dele (leads novos ainda sem loja definida).
  return { OR: [{ assigneeId: actor.id }, { queueId: { in: actor.queueIds } }, { contact: { store: { in: codes } } }] };
}

export function scopeWhere(actor: ChatActor): Prisma.ChatConversationWhereInput {
  const where = queueScopeWhere(actor);
  const channelScoped = !actor.channels || actor.channels.length > 1 ? where : { AND: [{ channel: { in: actor.channels } }, where] };
  const store = storeScopeWhere(actor);
  return store ? { AND: [channelScoped, store] } : channelScoped;
}

function queueScopeWhere(actor: ChatActor): Prisma.ChatConversationWhereInput {
  const rule = actorScopeRule(actor);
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
