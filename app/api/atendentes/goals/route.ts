import { randomUUID } from "node:crypto";
import { requireModule } from "@/lib/api-auth";
import { attendanceAccess, canConfigureAttendance } from "@/lib/attendants/access";
import { attendantKpis } from "@/lib/attendants/attribution";
import { goalProgress, monthBounds, type RewardRule } from "@/lib/attendants/performance";
import { readAttendanceSettings } from "@/lib/attendants/service";
import { brDay } from "@/lib/br-time";
import { prisma } from "@/lib/prisma";
import { parseGoalBody } from "@/lib/attendants/goal-input";
import { equivalentPercent } from "@/lib/attendants/reward";
import { goalBlockKey, ownReward, readGoalBlocks, saveBlock } from "@/lib/attendants/reward-store";

const DAY_MS = 24 * 60 * 60 * 1000;
const dayStart = (day: string) => new Date(`${day}T03:00:00.000Z`);
const num = (value: { toString(): string } | null) => (value === null ? null : Number(value));

/**
 * Metas dos atendentes no mês (usado em /vendas/metas, visão "Atendentes"): meta, premiação própria e realizado do mês
 * (vendas válidas e faturamento atribuídos ao atendimento, mesma regra do /atendentes).
 */
export async function GET(request: Request) {
  const guard = await requireModule("atendentes", "metas");
  if (guard.response) return guard.response;
  const access = await attendanceAccess(guard.user.id);
  if (!access.viewAll) return Response.json({ error: "Sem permissão para ver as metas da equipe de atendimento." }, { status: 403 });
  const today = brDay();
  const requested = new URL(request.url).searchParams.get("month") ?? "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : today.slice(0, 7);
  const bounds = monthBounds(`${month}-01`);
  const until = bounds.end < today ? bounds.end : today;
  try {
    const [blocks, settings, team, goals, rows] = await Promise.all([
      readGoalBlocks(month),
      readAttendanceSettings(),
      prisma.user.findMany({ where: { chatAgent: { isNot: null }, NOT: { banned: true } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      prisma.attendantGoal.findMany({ where: { month } }),
      month > today.slice(0, 7)
        ? Promise.resolve([])
        : prisma.attendanceSaleAttribution.findMany({
          where: { attendanceAt: { gte: dayStart(bounds.start), lt: new Date(dayStart(until).getTime() + DAY_MS) }, attendantId: { not: null } },
          select: { attendantId: true, conversationId: true, saleKey: true, aiStatus: true, aiQualified: true, manualDecision: true, netAmount: true },
        }),
    ]);
    const fallback: RewardRule = { mode: settings.commissionMode, value: settings.commissionValue, step: settings.commissionStep };
    const byUser = new Map<string, typeof rows>();
    for (const row of rows) if (row.attendantId) byUser.set(row.attendantId, [...(byUser.get(row.attendantId) ?? []), row]);
    const goalByUser = new Map(goals.map((goal) => [goal.userId, goal]));
    const members = new Map(team.map((member) => [member.id, member.name]));
    // Quem tem meta salva mas saiu do atendimento continua aparecendo (meta não some).
    const missing = goals.filter((goal) => !members.has(goal.userId)).map((goal) => goal.userId);
    if (missing.length) for (const user of await prisma.user.findMany({ where: { id: { in: missing } }, select: { id: true, name: true } })) members.set(user.id, user.name);
    const data = [...members].map(([id, name]) => {
      const goal = goalByUser.get(id);
      const reward = goal ? ownReward(goal, blocks.get(id)) : null;
      const kpis = attendantKpis((byUser.get(id) ?? []).map((row) => ({ ...row, netAmount: num(row.netAmount) })), reward ?? fallback);
      const target = goal ? { salesTarget: goal.salesTarget, revenueTarget: num(goal.revenueTarget), reward } : null;
      const progress = goalProgress(target, { validSales: kpis.validSales, revenue: kpis.revenue }, until, fallback);
      return {
        id, name,
        salesTarget: goal?.salesTarget ?? null,
        revenueTarget: num(goal?.revenueTarget ?? null),
        rewardMode: reward?.mode ?? null,
        rewardValue: reward?.value ?? null,
        rewardStep: reward?.step ?? null,
        reward: progress.reward,
        validSales: kpis.validSales,
        revenue: kpis.revenue,
        percent: progress.percent,
        status: progress.status,
      };
    }).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    return Response.json({ data: { month, attendants: data, fallback, canConfigure: access.configure } });
  } catch (error) {
    console.error("[atendentes] falha ao listar metas:", error);
    return Response.json({ error: "Não foi possível carregar as metas dos atendentes." }, { status: 500 });
  }
}


/** Gestor define/edita a meta mensal individual (vendas e/ou faturamento) e a premiação própria do atendente. */
export async function PUT(request: Request) {
  const guard = await requireModule("atendentes", "metas");
  if (guard.response) return guard.response;
  if (!(await canConfigureAttendance(guard.user.id))) {
    return Response.json({ error: "Sem permissão para definir metas (Permissões: Configurar metas e regras)." }, { status: 403 });
  }
  const parsed = parseGoalBody(await request.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const { userId, month, rewardMode, rewardValue, rewardStep, ...targets } = parsed.value;
  const block = rewardMode === "block" && rewardValue !== null && rewardStep !== null ? { value: rewardValue, step: rewardStep } : null;
  const goal = { ...targets, rewardMode: block ? "percentage" : rewardMode, rewardValue: block ? equivalentPercent(block) : rewardValue };
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) return Response.json({ error: "Atendente não encontrado." }, { status: 404 });
  try {
    const [saved] = await prisma.$transaction([
      prisma.attendantGoal.upsert({
        where: { userId_month: { userId, month } },
        create: { id: randomUUID(), userId, month, ...goal, updatedById: guard.user.id },
        update: { ...goal, updatedById: guard.user.id },
      }),
      saveBlock(goalBlockKey(month, userId), block),
    ]);
    return Response.json({ data: { userId: saved.userId, month: saved.month } });
  } catch (error) {
    console.error("[atendentes] falha ao salvar meta:", error);
    return Response.json({ error: "Não foi possível salvar a meta." }, { status: 500 });
  }
}
