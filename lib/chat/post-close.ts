import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { phoneVariants } from "@/lib/chat/phone";
import { isCourtesyClosing } from "@/lib/ai/closing";
import { aiJson } from "@/lib/ai/openai";
import { latestEnd, parseCourtesyVerdict, POST_CLOSE_INTENT_PROMPT, POST_END_WINDOW_MS, worthCourtesyCheck, type EndEvent } from "@/lib/ai/post-close-intent";

/** Comentário da pesquisa ainda pode chegar (nota dada há pouco e sem comentário): o texto é do NPS, não daqui. */
const SURVEY_COMMENT_WINDOW_MS = 10 * 60_000;
/** Exclusões que contam como fim do atendimento (pela equipe ou pela triagem automática). */
const DELETE_ACTIONS = ["conversation.delete", "conversation.not_campaign_reply"];

/** Últimas mensagens da conversa encerrada, para a IA entender a que o cliente está respondendo. */
async function closingContext(conversationId: string) {
  const rows = await prisma.chatMessage.findMany({
    where: { conversationId, internal: false, deletedAt: null },
    orderBy: { createdAt: "desc" },
    take: 6,
    select: { author: true, text: true },
  });
  return rows.reverse().map((row) => `${row.author === "customer" ? "Cliente" : "Loja"}: ${(row.text ?? "").slice(0, 300)}`).join("\n");
}

/** A IA lê a mensagem (com o fim da conversa como contexto) e decide se é só cortesia. Falha da IA = abre atendimento. */
async function aiSaysCourtesy(text: string, context: string) {
  try {
    const verdict = await aiJson<unknown>(
      [
        { role: "system", content: POST_CLOSE_INTENT_PROMPT },
        { role: "user", content: `${context ? `Fim da conversa (mais antigas primeiro):\n${context}\n\n` : "A conversa anterior foi removida pela equipe.\n\n"}Nova mensagem do cliente:\n${text}` },
      ],
      { feature: "post_close_courtesy", maxTokens: 120 },
    );
    return parseCourtesyVerdict(verdict);
  } catch (error) {
    console.warn("[chat] leitura de cortesia pós-encerramento:", error instanceof Error ? error.message : error);
    return false;
  }
}

/**
 * Só cortesia ("obrigada", "tchau, bom trabalho", "👍", elogio)? Óbvios na hora; o resto a IA lê com o fim da conversa
 * como contexto. Texto longo ou descadastro (SAIR/PARAR) nunca é cortesia.
 */
export async function isPostCloseCourtesy(text: string, conversationId: string | null) {
  if (!worthCourtesyCheck(text)) return false;
  return isCourtesyClosing(text) || aiSaysCourtesy(text, conversationId ? await closingContext(conversationId) : "");
}

/**
 * Mensagem logo depois do fim do atendimento (encerrado, pesquisa respondida ou conversa excluída) que é só
 * cortesia ("Disponham!", "valeu", "👍", elogio): não abre outro atendimento nem aciona a IA de atendimento.
 * "ok"/"obrigado" óbvios são reconhecidos na hora; o resto a IA lê e interpreta. Encerrada: a mensagem fica nela
 * (a equipe vê). Excluída: só fica no log. A pesquisa pendente e o comentário da nota seguem para o NPS.
 */
export async function absorbPostCloseCourtesy(reply: { externalId: string; phone: string; text: string; isText: boolean; receivedAt: Date }) {
  if (!reply.isText || !worthCourtesyCheck(reply.text)) return false;
  const phones = phoneVariants(reply.phone);
  const since = new Date(reply.receivedAt.getTime() - POST_END_WINDOW_MS);
  const [open, last, survey, pendingSurvey, deleted] = await Promise.all([
    prisma.chatConversation.findFirst({ where: { phone: { in: phones }, closedAt: null }, select: { id: true } }),
    prisma.chatConversation.findFirst({ where: { phone: { in: phones }, closedAt: { not: null } }, orderBy: { closedAt: "desc" }, select: { id: true, closedAt: true } }),
    prisma.npsFeedback.findFirst({ where: { phone: { in: phones }, answeredAt: { not: null } }, orderBy: { answeredAt: "desc" }, select: { answeredAt: true, comment: true, conversationId: true } }),
    prisma.npsFeedback.findFirst({ where: { phone: { in: phones }, status: "PENDING" }, select: { id: true } }),
    prisma.chatAudit.findFirst({
      where: { action: { in: DELETE_ACTIONS }, createdAt: { gte: since }, OR: phones.map((phone) => ({ before: { path: ["phone"], equals: phone } })) },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
  ]);
  if (open || pendingSurvey) return false;
  // Nota dada há pouco e ainda sem comentário: o texto pode ser o comentário da pesquisa.
  if (survey?.answeredAt && survey.comment === null && reply.receivedAt.getTime() - survey.answeredAt.getTime() <= SURVEY_COMMENT_WINDOW_MS) return false;

  const end = latestEnd([
    last?.closedAt ? { kind: "closed", at: last.closedAt } : null,
    survey?.answeredAt ? { kind: "survey", at: survey.answeredAt } : null,
    deleted ? { kind: "deleted", at: deleted.createdAt } : null,
  ] satisfies (EndEvent | null)[], reply.receivedAt);
  if (!end) return false;

  // Depois da pesquisa, a mensagem fica na conversa da pesquisa (se ainda existir); senão, na última encerrada.
  const surveyConversation = end.kind === "survey" && survey?.conversationId ? await prisma.chatConversation.findUnique({ where: { id: survey.conversationId }, select: { id: true } }) : null;
  const target = end.kind === "deleted" ? null : surveyConversation ?? last;
  if (!(await isPostCloseCourtesy(reply.text, target?.id ?? null))) return false;

  if (!target) {
    console.log(`[chat] cortesia de ${reply.phone} depois da conversa excluída: não abre atendimento (${reply.externalId})`);
    return true;
  }
  try {
    await prisma.chatMessage.create({ data: { conversationId: target.id, author: "customer", text: reply.text, externalId: reply.externalId, createdAt: reply.receivedAt } });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
  }
  console.log(`[chat] ${target.id}: cortesia depois do ${end.kind === "survey" ? "NPS" : "encerramento"} registrada sem reabrir`);
  return true;
}
