import { getUserAccess, requireModule } from "@/lib/api-auth";
import { addDays, brDay, brStartOfDay } from "@/lib/br-time";
import { requireChatActor, scopeWhere } from "@/lib/chat/access";
import { firstContactAfter } from "@/lib/nps-recovery";
import { NPS_SCALE } from "@/lib/nps-scale";
import { prisma } from "@/lib/prisma";
import { referralSummary } from "@/lib/referrals/server";
import type { TodayCounts } from "@/lib/today-tasks";
import type { Prisma } from "@/generated/prisma/client";

const NPS_DAYS = 30;

/** Fila e agenda dentro do escopo da pessoa (as mesmas regras de /chat e /chat/agenda). */
async function chatCounts(now: Date): Promise<Pick<TodayCounts, "returns" | "waiting">> {
  const guard = await requireChatActor(undefined, ["chat"]);
  if (guard.response) return { returns: null, waiting: null };
  const { actor } = guard;
  const scope = scopeWhere(actor);
  const team = actor.isAdmin || actor.allQueues === true || actor.capabilities["chat.viewAll"];
  const owner: Prisma.FollowUpWhereInput = team ? { OR: [{ userId: actor.id }, { conversation: scope }] } : { userId: actor.id };
  const tomorrow = brStartOfDay(addDays(brDay(now), 1));
  const queueWhere: Prisma.ChatConversationWhereInput = { AND: [scope, { status: "waiting", closedAt: null, assigneeId: null }] };
  const [overdue, today, queue, oldest, unanswered] = await Promise.all([
    prisma.followUp.count({ where: { AND: [owner, { status: "PENDING", dueAt: { lte: now } }] } }),
    prisma.followUp.count({ where: { AND: [owner, { status: "PENDING", dueAt: { gt: now, lt: tomorrow } }] } }),
    prisma.chatConversation.count({ where: queueWhere }),
    prisma.chatConversation.aggregate({ where: queueWhere, _min: { waitingSince: true } }),
    prisma.chatConversation.count({ where: { AND: [scope, { status: "in_progress", closedAt: null, waitingSince: { not: null } }] } }),
  ]);
  return { returns: { overdue, today, team }, waiting: { queue, oldest: oldest._min.waitingSince?.toISOString() ?? null, unanswered } };
}

/** Notas de 0 a 6 sem nenhuma mensagem da equipe depois da resposta (a mesma conta de /nps). */
async function pendingNegatives(now: Date) {
  const rows = await prisma.npsFeedback.findMany({
    where: { createdAt: { gte: new Date(now.getTime() - NPS_DAYS * 86_400_000) }, scale: NPS_SCALE, status: "ANSWERED", score: { lte: 6 }, answeredAt: { not: null } },
    select: { contactId: true, answeredAt: true },
  });
  if (!rows.length) return 0;
  const answers = rows.map((row) => ({ contactId: row.contactId, answeredAt: row.answeredAt! }));
  const messages = await prisma.chatMessage.findMany({
    where: {
      author: "agent",
      internal: false,
      deletedAt: null,
      authorUserId: { not: null },
      OR: [{ delivery: null }, { delivery: { not: "failed" } }],
      createdAt: { gt: new Date(Math.min(...answers.map((row) => row.answeredAt.getTime()))) },
      conversation: { contactId: { in: [...new Set(answers.map((row) => row.contactId))] } },
    },
    orderBy: { createdAt: "asc" },
    select: { createdAt: true, authorName: true, conversation: { select: { contactId: true } } },
  });
  const contacts = messages.map((message) => ({ contactId: message.conversation.contactId, createdAt: message.createdAt, authorName: message.authorName }));
  return answers.filter((row) => !firstContactAfter(row, contacts)).length;
}

/** "O que fazer hoje" do Painel. Cada bloco só vem para quem tem acesso à tela dele. */
export async function GET() {
  const guard = await requireModule("painel");
  if (guard.response) return guard.response;
  const access = await getUserAccess(guard.user.id);
  const now = new Date();
  try {
    const [chat, nps, rewards] = await Promise.all([
      access?.modules.chat ? chatCounts(now) : { returns: null, waiting: null },
      access?.modules.nps ? pendingNegatives(now) : null,
      access?.modules.indicacoes ? referralSummary(null) : null,
    ]);
    const data: TodayCounts = { ...chat, nps: nps === null ? null : { pending: nps }, rewards: rewards ? { pending: rewards.pendingRewards } : null };
    return Response.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[dashboard/today] falha ao contar as pendências:", error);
    return Response.json({ error: "Não foi possível carregar as pendências de hoje." }, { status: 500 });
  }
}
