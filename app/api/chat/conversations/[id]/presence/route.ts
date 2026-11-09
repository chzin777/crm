import { NextResponse } from "next/server";
import { getPresence } from "@/lib/chat/presence";
import { conversationNotFound, findScopedConversation, requireChatActor } from "@/lib/chat/access";
import { watchPresence } from "@/lib/whatsapp";

type Context = { params: Promise<{ id: string }> };

/** Se o cliente desta conversa está digitando ou gravando áudio agora. */
export async function GET(_request: Request, context: Context) {
  const guard = await requireChatActor();
  if (guard.response) return guard.response;
  const { id } = await context.params;
  const conversation = await findScopedConversation(guard.actor, id);
  if (!conversation) return conversationNotFound();

  void watchPresence(conversation.phone);
  return NextResponse.json({ presence: getPresence(conversation.phone) }, { headers: { "Cache-Control": "no-store" } });
}
