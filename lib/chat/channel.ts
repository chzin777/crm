import "server-only";
import { prisma } from "@/lib/prisma";
import { phoneVariants } from "@/lib/chat/phone";

/**
 * Número da empresa (phone_number_id) pelo qual o cliente escreveu por último.
 * A janela de 24h da Meta é por número: responder por outro número dá erro 131047 ("fora da janela")
 * mesmo com o cliente tendo escrito há poucos minutos. Nulo: usa o número principal.
 */
export async function channelForPhone(phone: string): Promise<string | null> {
  const conversation = await prisma.chatConversation.findFirst({
    where: { phone: { in: phoneVariants(phone) }, lastInboundAt: { not: null } },
    orderBy: { lastInboundAt: "desc" },
    select: { channelId: true },
  });
  return conversation?.channelId ?? null;
}

/** Número da empresa que recebeu a mensagem (para confirmar leitura e "digitando..." pelo mesmo número). */
export async function channelForMessage(externalId: string): Promise<string | null> {
  const message = await prisma.chatMessage.findUnique({ where: { externalId }, select: { conversation: { select: { channelId: true } } } });
  return message?.conversation.channelId ?? null;
}
