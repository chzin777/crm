import { getUserAccess, requireModule } from "@/lib/api-auth";
import { requireChatActor, scopeWhere } from "@/lib/chat/access";
import { connectAccount, disconnectAccount, getAccount, instagramFailure, webhookVerifyToken } from "@/lib/instagram/server";
import { prisma } from "@/lib/prisma";

/** Situação da conexão e contadores das abas. O token nunca sai daqui. */
export async function GET() {
  // Tela do Instagram e cartão da conexão em Configurações.
  const { actor, response } = await requireChatActor(undefined, ["instagram", "configuracoes"]);
  if (response) return response;
  const [access, account, unread, pending] = await Promise.all([
    getUserAccess(actor.id),
    getAccount(),
    prisma.chatConversation.count({ where: { AND: [{ channel: "instagram", closedAt: null, unreadCount: { gt: 0 } }, scopeWhere(actor)] } }),
    prisma.instagramComment.count({ where: { handledAt: null, hidden: false } }),
  ]);
  const canConfigure = access?.modules.configuracoes === true;
  return Response.json({
    data: {
      canConfigure,
      unread,
      pending,
      account: account && {
        username: account.username, lastSyncAt: account.lastSyncAt, lastWebhookAt: account.lastWebhookAt,
        // Situação técnica só para quem configura: para a equipe não há o que fazer.
        lastError: canConfigure ? account.lastError : null, directsPending: canConfigure && account.directsPendingAt !== null, connectedAt: account.connectedAt, connectedByName: account.connectedByName,
      },
      webhook: canConfigure ? { url: "https://crm.oticasbrasil.com.br/api/instagram/webhook", verifyToken: webhookVerifyToken() } : null,
    },
  });
}

export async function POST(request: Request) {
  const { user, response } = await requireModule("configuracoes");
  if (response) return response;
  const body = (await request.json().catch(() => ({}))) as { token?: unknown; pageId?: unknown };
  if (typeof body.token !== "string" || !body.token.trim()) return Response.json({ error: "Cole o token de acesso." }, { status: 400 });
  try {
    return Response.json({ data: await connectAccount({ token: body.token, pageId: typeof body.pageId === "string" ? body.pageId : undefined, userName: user.name }) });
  } catch (error) {
    return instagramFailure(error);
  }
}

export async function DELETE() {
  const { response } = await requireModule("configuracoes");
  if (response) return response;
  await disconnectAccount();
  return Response.json({ data: { ok: true } });
}
