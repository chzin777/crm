import { NextResponse } from "next/server";
import { conversationNotFound, findScopedConversation, requireChatActor } from "@/lib/chat/access";
import { addAudit, addSystemMessage } from "@/lib/chat/conversation";
import { openPurchaseDenial, resolvePurchaseDenial } from "@/lib/purchase-denial-db";

type Context = { params: Promise<{ id: string }> };

/** Cliente negou a compra e a equipe ainda não conferiu? */
export async function GET(_request: Request, context: Context) {
  const guard = await requireChatActor();
  if (guard.response) return guard.response;
  const conversation = await findScopedConversation(guard.actor, (await context.params).id);
  if (!conversation) return conversationNotFound();
  const denial = await openPurchaseDenial(conversation.phone);
  return NextResponse.json({ denial: denial && { orderKey: denial.orderKey, at: denial.at, cpfChecked: !!denial.checkedCpf } });
}

/** Cadastro conferido: libera as pesquisas pós-compra do número. */
export async function PATCH(_request: Request, context: Context) {
  const guard = await requireChatActor("chat.assume");
  if (guard.response) return guard.response;
  const conversation = await findScopedConversation(guard.actor, (await context.params).id);
  if (!conversation) return conversationNotFound();
  if (await resolvePurchaseDenial(conversation.phone, guard.actor.name)) {
    await addSystemMessage(conversation.id, `${guard.actor.name} conferiu o cadastro: pesquisas pós-compra liberadas para este número.`);
    await addAudit({ userId: guard.actor.id, action: "purchase-denial.resolve", targetId: conversation.contactId });
  }
  return NextResponse.json({ denial: null });
}
