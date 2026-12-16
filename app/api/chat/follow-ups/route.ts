import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { chatError, requireChatActor, scopeWhere } from "@/lib/chat/access";
import { AGENDA_LIMIT, AGENDA_STATUSES, isDay, monthOf, monthRange, type AgendaPayload, type AgendaStatus } from "@/lib/chat/agenda";
import { addDays, brDay, brStartOfDay } from "@/lib/br-time";

const statusWhere = (status: AgendaStatus, now: Date): Prisma.FollowUpWhereInput => {
  if (status === "pending") return { status: "PENDING" };
  if (status === "overdue") return { status: "PENDING", dueAt: { lte: now } };
  if (status === "completed") return { status: "COMPLETED" };
  if (status === "cancelled") return { status: "CANCELLED" };
  return {};
};

/** Dias inclusivos (Brasília) → intervalo de instantes. */
const between = (from: string, to: string): Prisma.FollowUpWhereInput => ({ dueAt: { gte: brStartOfDay(from), lt: brStartOfDay(addDays(to, 1)) } });

/** Agenda de retornos: os próprios ou, para quem vê todas as conversas, os da equipe dentro do escopo. */
export async function GET(request: Request) {
  const guard = await requireChatActor();
  if (guard.response) return guard.response;
  const { actor } = guard;
  const params = new URL(request.url).searchParams;

  const from = params.get("from");
  const to = params.get("to");
  if ((from || to) && (!isDay(from) || !isDay(to) || from > to)) return chatError("Período inválido.", 400);
  const status = AGENDA_STATUSES.find((item) => item === params.get("status")) ?? "pending";

  const canSeeTeam = actor.isAdmin || actor.allQueues === true || actor.capabilities["chat.viewAll"];
  const requested = (params.get("userId") ?? "").trim().slice(0, 64);
  const visible: Prisma.FollowUpWhereInput = { OR: [{ userId: actor.id }, { conversation: scopeWhere(actor) }] };
  const owner: Prisma.FollowUpWhereInput =
    !canSeeTeam || !requested || requested === actor.id ? { userId: actor.id } : requested === "all" ? visible : { AND: [{ userId: requested }, visible] };

  const now = new Date();
  const today = brDay(now);
  const month = monthRange(monthOf(today));
  const count = (...where: Prisma.FollowUpWhereInput[]) => prisma.followUp.count({ where: { AND: [owner, ...where] } });

  const [rows, overdue, todayCount, next7, completedMonth, members] = await Promise.all([
    prisma.followUp.findMany({
      where: { AND: [owner, statusWhere(status, now), from && to ? between(from, to) : {}] },
      orderBy: [{ dueAt: "asc" }, { id: "asc" }],
      take: AGENDA_LIMIT + 1,
      select: {
        id: true, conversationId: true, dueAt: true, note: true, status: true, completedAt: true, userId: true,
        user: { select: { name: true } },
        contact: { select: { name: true, phone: true } },
      },
    }),
    count(statusWhere("overdue", now)),
    count({ status: "PENDING" }, between(today, today)),
    count({ status: "PENDING" }, between(today, addDays(today, 6))),
    count({ status: "COMPLETED" }, between(month.from, month.to)),
    canSeeTeam
      ? prisma.user.findMany({ where: { id: { not: actor.id }, followUps: { some: visible } }, orderBy: { name: "asc" }, select: { id: true, name: true } })
      : [],
  ]);

  const items = rows.slice(0, AGENDA_LIMIT);
  const conversationIds = [...new Set(items.map((row) => row.conversationId))];
  const reachable = conversationIds.length === 0 ? [] : await prisma.chatConversation.findMany({ where: { AND: [{ id: { in: conversationIds } }, scopeWhere(actor)] }, select: { id: true } });
  const openable = new Set(reachable.map((row) => row.id));

  return NextResponse.json({
    items: items.map((row) => ({
      id: row.id,
      conversationId: row.conversationId,
      customerName: row.contact.name,
      phone: row.contact.phone ?? "",
      dueAt: row.dueAt.toISOString(),
      note: row.note,
      status: row.status,
      completedAt: row.completedAt?.toISOString() ?? null,
      userName: row.user.name,
      mine: row.userId === actor.id,
      canOpen: openable.has(row.conversationId),
    })),
    truncated: rows.length > AGENDA_LIMIT,
    summary: { overdue, today: todayCount, next7, completedMonth },
    canWrite: actor.capabilities["chat.assume"],
    members,
    canSeeTeam,
  } satisfies AgendaPayload);
}
