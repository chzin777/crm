import { requireModule } from "@/lib/api-auth";
import { attendanceAccess, canManageAttendanceAttributions } from "@/lib/attendants/access";
import { attendantKpis, type AttendanceAuditFact } from "@/lib/attendants/attribution";
import {
  categorizeRecords, dailyEvolution, goalProgress, matchesStore, monthBounds, negotiationBreakdown, npsSummary, resolveAttendantScope,
  rewardFor, storeRanking, sumGoals, type AttendantGoal, type PerformanceRecord, type RewardRule,
} from "@/lib/attendants/performance";
import { teamComparison } from "@/lib/attendants/board";
import { backfillCurrentMonthIfDue, readAttendanceSettings, refreshAttendanceAttributions } from "@/lib/attendants/service";
import { ownReward, readGoalBlocks } from "@/lib/attendants/reward-store";
import { prisma } from "@/lib/prisma";
import { brDay } from "@/lib/br-time";
import { storeFriendlyLabel } from "@/lib/stores";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function validDay(value: string) {
  if (!DAY.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function period(url: URL) {
  const today = brDay();
  const defaultFrom = `${today.slice(0, 7)}-01`;
  const from = url.searchParams.get("from") ?? defaultFrom;
  const to = url.searchParams.get("to") ?? today;
  if (!validDay(from) || !validDay(to) || from > to) return null;
  if ((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS > 92) return null;
  return { from, to, today, defaultFrom };
}

const dayStart = (day: string) => new Date(`${day}T03:00:00.000Z`);
const num = (value: { toString(): string } | null) => (value === null ? null : Number(value));
const fact = (row: PerformanceRecord): AttendanceAuditFact => ({
  conversationId: row.conversationId, saleKey: row.saleKey, aiStatus: row.aiStatus, aiQualified: row.aiQualified, manualDecision: row.manualDecision, netAmount: row.netAmount,
});
const goalOf = (row: { salesTarget: number | null; revenueTarget: { toString(): string } | null; rewardMode: string | null; rewardValue: { toString(): string } | null }, block: RewardRule | undefined): AttendantGoal => ({
  salesTarget: row.salesTarget,
  revenueTarget: num(row.revenueTarget),
  reward: ownReward(row, block),
});

/**
 * Painel de desempenho. Atendente (não gestor): TODAS as consultas presas ao próprio id (pedir outro = 403).
 * Gestor: equipe inteira ou um atendente (`attendantId`), metas da equipe e auditoria.
 */
export async function GET(request: Request) {
  const guard = await requireModule("atendentes");
  if (guard.response) return guard.response;
  const url = new URL(request.url);
  const dates = period(url);
  if (!dates) return Response.json({ error: "Período inválido. Escolha um intervalo de até 92 dias." }, { status: 400 });

  const access = await attendanceAccess(guard.user.id);
  const manager = access.viewAll;
  const scope = resolveAttendantScope({ userId: guard.user.id, manager, requested: url.searchParams.get("attendantId") });
  if (!scope.ok) return Response.json({ error: scope.error }, { status: scope.status });
  const attendantFilter = scope.attendantId ? { attendantId: scope.attendantId } : {};
  const store = url.searchParams.get("store")?.trim() || null;

  try {
    let settings = await readAttendanceSettings();
    const from = dayStart(dates.from);
    const toEnd = new Date(dayStart(dates.to).getTime() + DAY_MS);
    if (manager) {
      const existing = await prisma.attendanceSaleAttribution.count({ where: { attendanceAt: { gte: from, lt: toEnd } } });
      if (!existing && dates.from === dates.defaultFrom && dates.to === dates.today) {
        await backfillCurrentMonthIfDue();
        settings = await readAttendanceSettings();
      }
    }

    const month = monthBounds(dates.today);
    const [blocks, rows, monthRows, goals, nps, team] = await Promise.all([
      readGoalBlocks(dates.today.slice(0, 7)),
      prisma.attendanceSaleAttribution.findMany({
        where: { attendanceAt: { gte: from, lt: toEnd }, ...attendantFilter },
        orderBy: [{ attendanceAt: "desc" }, { saleDate: "desc" }],
        select: {
          id: true, conversationId: true, saleKey: true, attendantId: true, attendantName: true, orderNumber: true, invoiceNumber: true,
          attendanceAt: true, orderDate: true, saleDate: true, store: true, seller: true, customerName: true, netAmount: true, windowDays: true,
          aiStatus: true, aiQualified: true, aiConfidence: true, aiSummary: true, targetStore: true, manualDecision: true, reviewNote: true, reviewedAt: true,
          conversation: { select: { contact: { select: { name: true, phone: true } } } },
        },
      }),
      // Meta: sempre o mês corrente inteiro até hoje (independe do período e da loja escolhidos).
      prisma.attendanceSaleAttribution.findMany({
        where: { attendanceAt: { gte: dayStart(month.start), lt: new Date(dayStart(dates.today).getTime() + DAY_MS) }, ...attendantFilter },
        select: { id: true, conversationId: true, saleKey: true, attendantId: true, attendanceAt: true, saleDate: true, store: true, targetStore: true, netAmount: true, aiStatus: true, aiQualified: true, manualDecision: true },
      }),
      prisma.attendantGoal.findMany({ where: { month: dates.today.slice(0, 7), ...(scope.attendantId ? { userId: scope.attendantId } : {}) } }),
      prisma.npsFeedback.findMany({
        where: { status: "ANSWERED", scale: 10, score: { not: null }, answeredAt: { gte: from, lt: toEnd }, ...(scope.attendantId ? { attendantId: scope.attendantId } : { attendantId: { not: null } }) },
        select: { score: true },
      }),
      manager
        ? prisma.user.findMany({ where: { chatAgent: { isNot: null }, NOT: { banned: true } }, select: { id: true, name: true }, orderBy: { name: "asc" } })
        : Promise.resolve([]),
    ]);

    const records = rows.map((row) => ({
      ...row,
      attendanceAt: row.attendanceAt.toISOString(),
      saleDate: row.saleDate?.toISOString().slice(0, 10) ?? null,
      orderDate: row.orderDate?.toISOString().slice(0, 10) ?? null,
      netAmount: num(row.netAmount),
    }));
    const scoped = records.filter((row) => matchesStore(row, store));
    const facts = scoped.map(fact);
    const fallback: RewardRule = { mode: settings.commissionMode, value: settings.commissionValue, step: settings.commissionStep };
    const kpis = attendantKpis(facts, fallback);

    // Meta do mês: atendente = a dele; equipe = soma das metas, premiação somada por atendente (cada um com a sua regra).
    const monthRecords: PerformanceRecord[] = monthRows.map((row) => ({ ...row, attendanceAt: row.attendanceAt.toISOString(), saleDate: row.saleDate?.toISOString().slice(0, 10) ?? null, netAmount: num(row.netAmount) }));
    const monthKpis = attendantKpis(monthRecords.map(fact), fallback);
    const goalByUser = new Map(goals.map((row) => [row.userId, goalOf(row, blocks.get(row.userId))]));
    const ownGoal = scope.attendantId ? goalByUser.get(scope.attendantId) ?? null : sumGoals([...goalByUser.values()]);
    const progress = goalProgress(ownGoal, { validSales: monthKpis.validSales, revenue: monthKpis.revenue }, dates.today, fallback);
    if (!scope.attendantId) {
      const byAttendant = new Map<string, PerformanceRecord[]>();
      for (const row of monthRecords) if (row.attendantId) byAttendant.set(row.attendantId, [...(byAttendant.get(row.attendantId) ?? []), row]);
      progress.reward = Math.round([...byAttendant].reduce((sum, [userId, list]) => {
        const actual = attendantKpis(list.map(fact), fallback);
        return sum + rewardFor(goalByUser.get(userId)?.reward ?? fallback, actual) * 100;
      }, 0)) / 100;
    }
    const scopeGoal = scope.attendantId ? goalByUser.get(scope.attendantId) ?? null : null;

    const names = new Map<string, string>();
    for (const member of team) names.set(member.id, member.name);
    for (const row of records) if (row.attendantId && row.attendantName && !names.has(row.attendantId)) names.set(row.attendantId, row.attendantName);

    // Premiação de uma venda só: por bloco não existe (o prêmio sai da soma do mês).
    const saleReward = (attendantId: string | null, revenue: number) => {
      const rule = (attendantId ? goalByUser.get(attendantId)?.reward : null) ?? fallback;
      return rule.mode === "block" ? null : rewardFor(rule, { validSales: 1, revenue });
    };
    const items = categorizeRecords(scoped).map(({ record: row, category }) => ({
      id: row.id,
      category,
      conversationId: row.conversationId,
      saleKey: row.saleKey,
      customerName: row.customerName ?? row.conversation.contact.name,
      customerPhone: row.conversation.contact.phone,
      attendantId: row.attendantId,
      attendantName: row.attendantName ?? "Sem atendente identificado",
      orderNumber: row.orderNumber,
      invoiceNumber: row.invoiceNumber,
      attendanceAt: row.attendanceAt,
      orderDate: row.orderDate,
      saleDate: row.saleDate,
      store: row.store,
      seller: row.seller,
      netAmount: row.netAmount,
      // Premiação da venda válida pela regra do atendente (ou a geral).
      reward: category === "confirmed" ? saleReward(row.attendantId, row.netAmount ?? 0) : null,
      windowDays: row.windowDays,
      aiStatus: row.aiStatus,
      aiQualified: row.aiQualified,
      aiConfidence: row.aiConfidence,
      aiSummary: row.aiSummary,
      targetStore: row.targetStore,
      manualDecision: row.manualDecision,
      reviewNote: row.reviewNote,
      reviewedAt: row.reviewedAt?.toISOString() ?? null,
    }));

    const storeRows = await prisma.store.findMany({ select: { number: true, name: true, city: true, neighborhoods: true } }).catch(() => []);
    return Response.json({
      view: manager ? "manager" : "attendant",
      me: { id: guard.user.id, name: guard.user.name },
      scope: { attendantId: scope.attendantId, attendantName: scope.attendantId ? names.get(scope.attendantId) ?? guard.user.name : null },
      period: { from: dates.from, to: dates.to, today: dates.today },
      settings,
      canReview: access.audit,
      canConfigure: access.configure,
      attendants: manager ? [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR")) : [],
      stores: [...new Set(records.map((row) => (row.saleKey ? row.store : row.targetStore ?? row.store)).filter((value): value is string => !!value))].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })),
      // Nome das lojas no filtro, igual ao Vendas ao Vivo ("Loja 18 · Setor Bueno").
      storeLabels: Object.fromEntries([...new Set(records.map((row) => (row.saleKey ? row.store : row.targetStore ?? row.store)).filter((value): value is string => !!value))].map((code) => [code, storeFriendlyLabel(storeRows, code)])),
      // Visão geral do gestor: uma linha por atendente (clicar foca nele). Focado/atendente: não vai.
      team: manager && !scope.attendantId
        ? teamComparison({ members: [...names].map(([id, name]) => ({ id, name })), records: scoped, monthRecords, goals: goalByUser, fallback, today: dates.today })
        : [],
      kpis: { ...kpis, attendances: new Set(scoped.map((row) => row.conversationId)).size, negotiation: negotiationBreakdown(scoped), nps: npsSummary(nps.map((row) => row.score!)) },
      goal: { month: dates.today.slice(0, 7), ...progress, rule: scopeGoal?.reward ?? (scope.attendantId ? fallback : null) },
      goalInput: scopeGoal ? { salesTarget: scopeGoal.salesTarget, revenueTarget: scopeGoal.revenueTarget, reward: scopeGoal.reward } : null,
      evolution: dailyEvolution(scoped, dates.from, dates.to),
      ranking: storeRanking(scoped),
      items,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[atendentes] falha ao carregar painel:", error);
    return Response.json({ error: "Não foi possível carregar o desempenho dos atendentes." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const guard = await requireModule("atendentes");
  if (guard.response) return guard.response;
  if (!(await canManageAttendanceAttributions(guard.user.id))) {
    return Response.json({ error: "Sem permissão para auditar atendimentos (Permissões: Auditar atendimentos)." }, { status: 403 });
  }

  let body: { from?: unknown; to?: unknown };
  try {
    body = await request.json() as { from?: unknown; to?: unknown };
  } catch {
    return Response.json({ error: "Corpo da solicitação inválido." }, { status: 400 });
  }
  const today = brDay();
  const defaultFrom = `${today.slice(0, 7)}-01`;
  if ((body.from !== undefined && typeof body.from !== "string") || (body.to !== undefined && typeof body.to !== "string")) {
    return Response.json({ error: "Informe as datas do período no formato AAAA-MM-DD." }, { status: 400 });
  }
  const from = typeof body.from === "string" ? body.from : defaultFrom;
  const to = typeof body.to === "string" ? body.to : today;
  if (!from || !to || !validDay(from) || !validDay(to) || from > to ||
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS > 92) {
    return Response.json({ error: "Período inválido. Escolha um intervalo de até 92 dias." }, { status: 400 });
  }

  try {
    const settings = await readAttendanceSettings();
    const result = await refreshAttendanceAttributions(from, to, settings.attributionWindowDays);
    return Response.json({ ok: true, ...result });
  } catch (error) {
    console.error("[atendentes] falha na atualização:", error);
    return Response.json({ error: "Não foi possível cruzar as conversas com as vendas do VMSET." }, { status: 503 });
  }
}
