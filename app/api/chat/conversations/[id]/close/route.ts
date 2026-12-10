import { NextResponse } from "next/server";
import { chatError, conversationNotFound, findScopedConversation, requireChatActor } from "@/lib/chat/access";
import { closeConversation } from "@/lib/chat/actions";
import { learnFromClosedConversation } from "@/lib/ai/gold-conversation";
import { addSystemMessage, isWindowOpen } from "@/lib/chat/conversation";
import { closeNpsContext, sendSatisfactionSurvey } from "@/lib/chat/nps";
import { ChatRuleError } from "@/lib/chat/outbound";

type Context = { params: Promise<{ id: string }> };

/** Contexto do diálogo de encerramento: pesquisa ou encerramento recente sugere encerrar sem NPS. */
export async function GET(_request: Request, context: Context) {
  const guard = await requireChatActor("chat.close");
  if (guard.response) return guard.response;
  const { id } = await context.params;
  const conversation = await findScopedConversation(guard.actor, id);
  if (!conversation) return conversationNotFound();
  return NextResponse.json({ data: await closeNpsContext(conversation) });
}

export async function POST(request: Request, context: Context) {
  const guard = await requireChatActor("chat.close");
  if (guard.response) return guard.response;
  const { id } = await context.params;
  const conversation = await findScopedConversation(guard.actor, id);
  if (!conversation) return conversationNotFound();
  // Sem corpo (clientes antigos): mantém o envio da pesquisa. Só `false` explícito encerra sem NPS.
  const body = (await request.json().catch(() => null)) as { sendNps?: unknown } | null;
  const sendNps = body?.sendNps !== false;

  try {
    await closeConversation(conversation, guard.actor, sendNps ? `${guard.actor.name} encerrou a conversa` : `${guard.actor.name} encerrou a conversa sem pesquisa de satisfação (NPS)`, undefined, undefined, { sendNps });
    // Venda faturada desde o início da conversa: o atendimento vira exemplo para a IA (em segundo plano).
    void learnFromClosedConversation(conversation.id, guard.actor.id);
    if (!sendNps) {
      // Nenhuma pesquisa sai e nenhuma avaliação fica aguardando nota deste encerramento.
      if (!isWindowOpen(conversation.lastInboundAt)) await addSystemMessage(conversation.id, "Despedida não enviada: o cliente não escreve há mais de 24h.");
    } else if (isWindowOpen(conversation.lastInboundAt)) await sendSatisfactionSurvey(conversation, conversation.assigneeId ?? guard.actor.id);
    // Sem isso parece que o sistema esqueceu: a Meta só aceita mensagem livre até 24h depois da última do cliente.
    else await addSystemMessage(conversation.id, "Despedida e pesquisa de satisfação não enviadas: o cliente não escreve há mais de 24h.");
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ChatRuleError) return chatError(error.message, error.status);
    throw error;
  }
}
