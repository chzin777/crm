import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { phoneVariants } from "@/lib/chat/phone";
import { isCourtesyClosing } from "@/lib/ai/closing";
import { isPostCloseCourtesy } from "@/lib/ai/ai-close";

/**
 * "valeu"/"ok"/"👍" logo depois de a conversa ser encerrada: a mensagem fica na conversa encerrada (a equipe vê),
 * sem abrir outro atendimento nem disparar nova despedida. A pesquisa de satisfação pendente continua valendo.
 */
export async function absorbPostCloseCourtesy(reply: { externalId: string; phone: string; text: string; isText: boolean; receivedAt: Date }) {
  if (!reply.isText || !isCourtesyClosing(reply.text)) return false;
  const phones = phoneVariants(reply.phone);
  const [open, last, survey] = await Promise.all([
    prisma.chatConversation.findFirst({ where: { phone: { in: phones }, closedAt: null }, select: { id: true } }),
    prisma.chatConversation.findFirst({ where: { phone: { in: phones }, closedAt: { not: null } }, orderBy: { closedAt: "desc" }, select: { id: true, closedAt: true } }),
    // Nota/comentário da pesquisa respondidos depois do encerramento: o "Disponham!" ao agradecimento também é cortesia.
    prisma.npsFeedback.findFirst({ where: { phone: { in: phones }, answeredAt: { not: null } }, orderBy: { answeredAt: "desc" }, select: { answeredAt: true } }),
  ]);
  if (!last?.closedAt) return false;
  const surveyAt = survey?.answeredAt && survey.answeredAt > last.closedAt ? survey.answeredAt : null;
  if (!isPostCloseCourtesy({ text: reply.text, isText: reply.isText, lastClosedAt: surveyAt ?? last.closedAt, receivedAt: reply.receivedAt, hasOpen: !!open })) return false;
  try {
    await prisma.chatMessage.create({ data: { conversationId: last.id, author: "customer", text: reply.text, externalId: reply.externalId, createdAt: reply.receivedAt } });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
  }
  console.log(`[chat] ${last.id}: cortesia depois do encerramento registrada sem reabrir`);
  return true;
}
