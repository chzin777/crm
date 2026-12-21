import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireChatActor, scopeWhere } from "@/lib/chat/access";

/**
 * Contador do item "Atendimento" da barra lateral: conversas na fila aguardando atendimento (no escopo do usuário)
 * + atendimentos dele com mensagem não lida. Leve e sem marcar presença (roda em qualquer página).
 */
export async function GET() {
  const guard = await requireChatActor();
  if (guard.response) return guard.response;
  const { actor } = guard;
  const scope = scopeWhere(actor);
  const pending = (channel: string) => prisma.chatConversation.count({ where: { AND: [scope, { channel, closedAt: null, OR: [{ status: "waiting", assigneeId: null }, { assigneeId: actor.id, unreadCount: { gt: 0 } }] }] } });
  const [waiting, mine, instagram] = await Promise.all([
    prisma.chatConversation.count({ where: { AND: [scope, { channel: "whatsapp", status: "waiting", closedAt: null, assigneeId: null }] } }),
    prisma.chatConversation.count({ where: { AND: [scope, { channel: "whatsapp", assigneeId: actor.id, closedAt: null, unreadCount: { gt: 0 } }] } }),
    actor.channels?.includes("instagram") ? pending("instagram") : 0,
  ]);
  return NextResponse.json({ count: waiting + mine, waiting, mine, instagram }, { headers: { "Cache-Control": "no-store" } });
}
