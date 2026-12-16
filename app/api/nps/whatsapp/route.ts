import { prisma } from "@/lib/prisma";
import { requireApiSession } from "@/lib/api-auth";
import { startOfBrazilDay } from "@/lib/chat/format";
import { forbidUnless } from "@/lib/api-auth";
import { NPS_SCALE, NPS_SURVEY_TYPES } from "@/lib/nps-scale";
import { customerScores, funnelOf, npsFromValues, npsFunnel, rankBy, scoreOf, type ScoreView } from "@/lib/nps-funnel";
import { firstContactAfter, isNegative, latestWithNegatives } from "@/lib/nps-recovery";
import { NPS_SEGMENTS, customerKind, isNpsSegment, rankAnswers, segmentOf, segmentWhere, type NpsSegmentId } from "@/lib/nps-segments";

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
  // Recorte por gatilho (?segment=atendimento|pedido|adaptacao): cada um com as próprias contagens, sem misturar.
  const segment: NpsSegmentId | null = isNpsSegment(params.get("segment")) ? (params.get("segment") as NpsSegmentId) : null;
  const store = params.get("store")?.trim() || null;
  const viewType = segment ? null : VIEW_TYPE[view];
  const base = { createdAt: { gte: since }, scale: NPS_SCALE, ...attribution, ...(store ? { store } : {}) };
  const where = { ...base, ...(viewType ? { surveyType: viewType } : {}), ...(segment ? segmentWhere(segment) : {}) };

  const [sent, answeredRows, attendants, dispatches, sentBySegment, segmentAnswers, storeRows] = await Promise.all([
    prisma.npsFeedback.count({ where }),
    prisma.npsFeedback.findMany({
      where: { ...where, status: "ANSWERED", score: { not: null } },
      orderBy: { answeredAt: "desc" },
      select: {
        id: true, contactId: true, score: true, comment: true, answeredAt: true, surveyType: true, source: true,
        responderType: true, orderKey: true, store: true, seller: true, conversationId: true,
        contact: { select: { name: true, phone: true, purchases: true, ecommercePurchases: true } },
        attendant: { select: { id: true, name: true } },
        queue: { select: { name: true } },
      },
    }),
    prisma.user.findMany({
      where: { npsFeedbacks: { some: { createdAt: { gte: since }, scale: NPS_SCALE } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.npsDispatch.findMany({ where: { createdAt: { gte: since } }, select: { surveyType: true, source: true, status: true, failureReason: true } }),
    // Comparativo dos recortes (mesmos filtros de período, atendente e loja).
    prisma.npsFeedback.groupBy({ by: ["surveyType", "source"], where: base, _count: { _all: true } }),
    prisma.npsFeedback.findMany({ where: { ...base, status: "ANSWERED", score: { not: null } }, select: { surveyType: true, source: true, score: true } }),
    prisma.npsFeedback.findMany({ where: { createdAt: { gte: since }, scale: NPS_SCALE, store: { not: null } }, distinct: ["store"], select: { store: true } }),
  ]);

  const answers = answeredRows.map((row) => ({ ...row, score: row.score ?? 0, answeredAt: row.answeredAt ?? new Date() }));
  const bySegment = NPS_SEGMENTS.map((item) => {
    const own = segmentAnswers.filter((row) => segmentOf(row) === item.id).map((row) => row.score ?? 0);
    const total = sentBySegment.filter((row) => segmentOf(row) === item.id).reduce((sum, row) => sum + row._count._all, 0);
    return { segment: item.id, sent: total, answered: own.length, responseRate: percent(own.length, total), ...npsFromValues(own) };
  });
  const segmentFunnel = NPS_SEGMENTS.map((item) => ({ segment: item.id, ...funnelOf(dispatches.filter((row) => segmentOf(row) === item.id)) }));
  const stores = storeRows.map((row) => row.store).filter((name): name is string => Boolean(name)).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));

  // Clientes que responderam no período: Nota 1 e Nota 2 vêm do histórico completo (a Nota 2 chega 30 dias depois).
  // Notas por cliente (Nota 1 + Nota 2) só na visão geral; num recorte cada resposta conta uma vez.
  const contactIds = segment ? [] : [...new Set(answers.map((row) => row.contactId))].slice(0, CUSTOMER_LIMIT);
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
  const metrics = segment ? npsFromValues(answers.map((row) => row.score)) : npsFromValues(values);
  const personOf = (row: (typeof answers)[number]) => (row.responderType === "ai" ? "Assistente IA" : row.attendant?.name ?? row.seller);

  // Lista: as mais recentes e todas as negativas, com o primeiro contato da equipe depois da nota.
  const listed = latestWithNegatives(answers, LATEST_LIMIT);
  const negatives = listed.filter(isNegative);
  const [teamMessages, openConversations] = negatives.length
    ? await Promise.all([
        prisma.chatMessage.findMany({
          where: {
            author: "agent", internal: false, deletedAt: null, authorUserId: { not: null },
            OR: [{ delivery: null }, { delivery: { not: "failed" } }],
            createdAt: { gt: new Date(Math.min(...negatives.map((row) => row.answeredAt.getTime()))) },
            conversation: { contactId: { in: [...new Set(negatives.map((row) => row.contactId))] } },
          },
          orderBy: { createdAt: "asc" },
          select: { createdAt: true, authorName: true, conversation: { select: { contactId: true } } },
        }),
        // A conversa da pesquisa pode já estar encerrada: se houver uma aberta com o cliente, é nela que se fala.
        prisma.chatConversation.findMany({ where: { openKey: { in: negatives.map((row) => row.contactId) } }, select: { id: true, contactId: true } }),
      ])
    : [[], []];
  const contacts = teamMessages.map((message) => ({ contactId: message.conversation.contactId, createdAt: message.createdAt, authorName: message.authorName }));
  const contactOf = new Map(negatives.map((row) => [row.id, firstContactAfter(row, contacts)]));
  const openOf = new Map(openConversations.map((row) => [row.contactId, row.id]));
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
    byType: NPS_SURVEY_TYPES.filter((type) => type !== "ECOMMERCE").map((type) => ({ type, ...npsFromValues(scored.map((customer) => (type === "ATENDIMENTO" ? customer.note1 : customer.note2)).filter((value): value is number => value !== null)) })),
    funnel: { ...npsFunnel(dispatches), bySegment: segmentFunnel },
    segment,
    bySegment,
    storeOptions: stores,
    distribution: SCORES.map((score) => ({ score, count: countOf(score) })),
    latest: listed.map((row) => ({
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
      // Contexto da resposta: recorte, cliente ou lead, conversa e telefone.
      segment: segmentOf(row),
      customerKind: customerKind(row.contact),
      conversationId: (isNegative(row) ? openOf.get(row.contactId) : null) ?? row.conversationId,
      contactedAt: contactOf.get(row.id)?.at ?? null,
      contactedBy: contactOf.get(row.id)?.by ?? null,
      phone: row.contact.phone,
    })),
    stores: segment ? rankAnswers(answers, (row) => row.store) : rankBy(inView, view, (customer) => customer.store),
    people: segment ? rankAnswers(answers, personOf) : rankBy(inView, view, (customer) => customer.person),
    customers: scored.map((customer) => ({
      ...customer,
      name: names.get(customer.contactId) ?? "Cliente",
      note1Pending: customer.note1 === null && awaiting.has(`${customer.contactId}:ATENDIMENTO`),
      note2Pending: customer.note2 === null && (awaiting.has(`${customer.contactId}:PRODUTO_ADAPTACAO`) || Date.now() - new Date(customer.lastAnsweredAt).getTime() < 30 * DAY_MS),
    })),
    attendants,
  });
}
