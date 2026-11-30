import { prisma } from "@/lib/prisma";
import { requireApiSession } from "@/lib/api-auth";
import { startOfBrazilDay } from "@/lib/chat/format";
import { forbidUnless } from "@/lib/api-auth";
import { NPS_SCALE, NPS_SURVEY_TYPES } from "@/lib/nps-scale";
import { customerScores, npsFromValues, npsFunnel, rankBy, scoreOf, type ScoreView } from "@/lib/nps-funnel";

const DAY_MS = 86_400_000;
const LATEST_LIMIT = 100;
const CUSTOMER_LIMIT = 300;
const SCORES = Array.from({ length: 11 }, (_, index) => 10 - index);
const VIEWS: ScoreView[] = ["composite", "note1", "note2"];
const VIEW_TYPE: Record<ScoreView, string | null> = { composite: null, note1: "ATENDIMENTO", note2: "PRODUTO_ADAPTACAO" };

function periodStart(period: string | null) {
  if (period === "today") return startOfBrazilDay();
  return new Date(Date.now() - (period === "7d" ? 7 : period === "90d" ? 90 : 30) * DAY_MS);
}

const percent = (part: number, total: number) => (total ? Math.round((part / total) * 100) : 0);

/**
 * Painel de NPS (0 a 10) em duas notas: Nota 1 (atendimento, 30 min) e Nota 2 (produto, 30 dias).
 * Indicadores e rankings pela média do cliente (composta) ou só por uma das notas (?view=note1|note2).
 * Funil de envio (enviadas, entregues, lidas, falhas) por pesquisa. Pesquisas antigas de 1 a 5 ficam fora.
 */
export async function GET(request: Request) {
  const forbidden = await forbidUnless("nps/whatsapp", "GET");
  if (forbidden) return forbidden;
  const user = await requireApiSession();
  if (!user) return Response.json({ error: "Não autenticado." }, { status: 401 });

  const params = new URL(request.url).searchParams;
  const since = periodStart(params.get("period"));
  const view: ScoreView = VIEWS.includes(params.get("view") as ScoreView) ? (params.get("view") as ScoreView) : "composite";
  const attendantId = params.get("attendantId") || undefined;
  const attribution = attendantId === "ai" ? { responderType: "ai" } : attendantId === "human" ? { OR: [{ responderType: "human" }, { attendantId: { not: null } }] } : attendantId ? { attendantId } : {};
  const viewType = VIEW_TYPE[view];
  const where = { createdAt: { gte: since }, scale: NPS_SCALE, ...attribution, ...(viewType ? { surveyType: viewType } : {}) };

  const [sent, answeredRows, attendants, dispatches] = await Promise.all([
    prisma.npsFeedback.count({ where }),
    prisma.npsFeedback.findMany({
      where: { ...where, status: "ANSWERED", score: { not: null } },
      orderBy: { answeredAt: "desc" },
      select: {
        id: true, contactId: true, score: true, comment: true, answeredAt: true, surveyType: true, source: true,
        responderType: true, orderKey: true, store: true, seller: true,
        contact: { select: { name: true } },
        attendant: { select: { id: true, name: true } },
        queue: { select: { name: true } },
      },
    }),
    prisma.user.findMany({
      where: { npsFeedbacks: { some: { createdAt: { gte: since }, scale: NPS_SCALE } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.npsDispatch.findMany({ where: { createdAt: { gte: since } }, select: { surveyType: true, status: true, failureReason: true } }),
  ]);

  const answers = answeredRows.map((row) => ({ ...row, score: row.score ?? 0, answeredAt: row.answeredAt ?? new Date() }));

  // Clientes que responderam no período: Nota 1 e Nota 2 vêm do histórico completo (a Nota 2 chega 30 dias depois).
  const contactIds = [...new Set(answers.map((row) => row.contactId))].slice(0, CUSTOMER_LIMIT);
  const [history, pending] = contactIds.length
    ? await Promise.all([
        prisma.npsFeedback.findMany({
          where: { contactId: { in: contactIds }, scale: NPS_SCALE, status: "ANSWERED", score: { not: null }, ...attribution },
          select: { contactId: true, surveyType: true, score: true, answeredAt: true, store: true, seller: true, responderType: true, attendant: { select: { name: true } } },
        }),
        prisma.npsFeedback.findMany({ where: { contactId: { in: contactIds }, scale: NPS_SCALE, status: "PENDING" }, select: { contactId: true, surveyType: true } }),
      ])
    : [[], []];
  const names = new Map(answers.map((row) => [row.contactId, row.contact.name]));
  const awaiting = new Set(pending.map((row) => `${row.contactId}:${row.surveyType}`));
  const scored = customerScores(history.map((row) => ({
    contactId: row.contactId, surveyType: row.surveyType, score: row.score ?? 0, answeredAt: row.answeredAt ?? new Date(),
    store: row.store, person: row.responderType === "ai" ? "Assistente IA" : row.attendant?.name ?? row.seller,
  })));
  // Na visão de uma nota só, entra quem tem aquela nota.
  const inView = scored.filter((customer) => scoreOf(customer, view) !== null);
  const values = inView.map((customer) => scoreOf(customer, view)!);
  const metrics = npsFromValues(values);
  const countOf = (score: number) => answers.filter((row) => row.score === score).length;

  return Response.json({
    view,
    summary: {
      sent,
      answered: answers.length,
      customers: metrics.count,
      responseRate: percent(answers.length, sent),
      average: metrics.average,
      sum: metrics.sum,
      nps: metrics.nps,
      promoters: percent(metrics.promoters, metrics.count),
      neutral: percent(metrics.neutrals, metrics.count),
      detractors: percent(metrics.detractors, metrics.count),
      promotersCount: metrics.promoters,
      neutralCount: metrics.neutrals,
      detractorsCount: metrics.detractors,
      withComment: answers.filter((row) => row.comment).length,
    },
    byType: NPS_SURVEY_TYPES.map((type) => ({ type, ...npsFromValues(scored.map((customer) => (type === "ATENDIMENTO" ? customer.note1 : customer.note2)).filter((value): value is number => value !== null)) })),
    funnel: npsFunnel(dispatches),
    distribution: SCORES.map((score) => ({ score, count: countOf(score) })),
    latest: answers.slice(0, LATEST_LIMIT).map((row) => ({
      id: row.id,
      contactId: row.contactId,
      score: row.score,
      comment: row.comment,
      answeredAt: row.answeredAt,
      surveyType: row.surveyType,
      source: row.source,
      orderKey: row.orderKey,
      store: row.store,
      seller: row.seller,
      contact: row.contact,
      attendant: row.responderType === "ai" ? { name: "Assistente IA", isAi: true } : row.attendant ? { name: row.attendant.name, isAi: false } : null,
      queue: row.queue,
    })),
    stores: rankBy(inView, view, (customer) => customer.store),
    people: rankBy(inView, view, (customer) => customer.person),
    customers: scored.map((customer) => ({
      ...customer,
      name: names.get(customer.contactId) ?? "Cliente",
      note1Pending: customer.note1 === null && awaiting.has(`${customer.contactId}:ATENDIMENTO`),
      note2Pending: customer.note2 === null && (awaiting.has(`${customer.contactId}:PRODUTO_ADAPTACAO`) || Date.now() - new Date(customer.lastAnsweredAt).getTime() < 30 * DAY_MS),
    })),
    attendants,
  });
}
