import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { addDays, brDay } from "@/lib/br-time";
import { parseBirthDate, weekKeys, birthdayKey } from "@/lib/birthday";
import { orderedStages, resolveStageConfigs, type LegacyPipelineRules, type StageId } from "@/lib/pipeline-stages";
import { parseBrl, SALES_PIPELINE, type PipelineCard } from "@/lib/sales-pipeline";
import { goalMonthKey, shiftMonth, storeLabel } from "@/lib/seller-goals-shared";
import { viewerScope, type Viewer } from "@/lib/app-sales";

/**
 * Painéis de ação do app (aba Vendas/Loja):
 * vendedor = clientes para reativar, receitas vencendo, orçamentos parados e aniversariantes da semana (carteira dele);
 * gerente/admin = comparativo do mês, atendimento por vendedor, funil da loja e mix vendido (lojas do recorte).
 */

const LIST_LIMIT = 30;
const STALLED_DAYS = 3;
const round = (value: number) => Math.round(value * 100) / 100;
const toStore = (value: string | number | null | undefined) => {
  const number = Number.parseInt(String(value ?? "").trim(), 10);
  return Number.isFinite(number) ? number : null;
};

type Person = { id: string; nome: string; telefone: string | null; loja: string | null };
const person = (row: { id: string; name: string; phone: string | null; store: string | null }): Person => ({
  id: row.id,
  nome: row.name,
  telefone: row.phone,
  loja: toStore(row.store) !== null ? storeLabel(toStore(row.store)) : null,
});

async function readPipeline() {
  const [settings, stages, pipeline] = await Promise.all([
    prisma.crmWorkspaceData.findUnique({ where: { key: "settings" } }),
    prisma.crmWorkspaceData.findUnique({ where: { key: "pipeline-stages" } }),
    prisma.crmWorkspaceData.findUnique({ where: { key: "pipeline" } }),
  ]);
  const legacy = ((settings?.value as { pipelineRules?: LegacyPipelineRules } | null)?.pipelineRules ?? {}) as LegacyPipelineRules;
  const configs = resolveStageConfigs(stages?.value, legacy);
  const cards = (Array.isArray(pipeline?.value) ? (pipeline.value as unknown as PipelineCard[]) : []).filter((card) => card.pipelineId === SALES_PIPELINE);
  const order = orderedStages(SALES_PIPELINE, configs).map((stage) => ({ id: stage.id as StageId, titulo: configs[stage.id].titulo }));
  return { cards, order };
}

const cardValue = (card: PipelineCard) => card.valorFaturado ?? card.estimatedValue ?? parseBrl(card.valor) ?? 0;
const daysSince = (iso: string | undefined, now: number) => {
  const at = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(at) ? Math.max(0, Math.floor((now - at) / 86_400_000)) : null;
};

export async function insightsForViewer(viewer: Viewer, monthInput: string | null, storeInput: string | null) {
  const scope = await viewerScope(viewer, storeInput);
  if (!scope.linked) return { view: viewer.view, linked: false, reason: scope.reason };
  if (viewer.view === "vendedor") return { view: viewer.view, linked: true, ...(await sellerInsights(viewer.id, scope.sellerVariants)) };
  return { view: viewer.view, linked: true, ...(await storeInsights(scope.stores, scope.filter, monthInput)) };
}

/* ----------------------------------------------------------------------------- vendedor */

async function sellerInsights(userId: string, variants: string[]) {
  const today = brDay();
  // Carteira do vendedor: quem já comprou com ele no VMSet.
  const mine = Prisma.sql`SELECT DISTINCT "sourceKey" FROM "VmsetSale" WHERE type = 'Venda' AND "sourceKey" IS NOT NULL AND upper(trim(seller)) = ANY(${variants}::text[])`;
  const reachable = Prisma.sql`c."marketingOptOut" = false AND c."invalidWhatsApp" = false AND coalesce(c.phone, '') <> ''`;

  const [reactivate, lensDue, prescriptions, birthdayPool, stalled] = await Promise.all([
    // Última compra (com qualquer vendedor) entre 12 e 24 meses atrás: hora de trocar armação/receita.
    prisma.$queryRaw<{ id: string; name: string; phone: string | null; store: string | null; last: string; spent: number; total: number }[]>`
      WITH last AS (
        SELECT v."sourceKey", max(v."orderDate") AS last FROM "VmsetSale" v
        WHERE v.type = 'Venda' AND v."sourceKey" IN (${mine}) GROUP BY 1
      )
      SELECT c.id, c.name, c.phone, c.store, to_char(l.last, 'YYYY-MM-DD') AS last, coalesce(c."totalSpent", 0)::float8 AS spent,
        count(*) OVER ()::int AS total
      FROM last l JOIN "Contact" c ON c."sourceKey" = l."sourceKey"
      WHERE l.last >= (${today}::date - interval '24 months') AND l.last < (${today}::date - interval '12 months') AND ${reachable}
      ORDER BY l.last DESC
      LIMIT ${LIST_LIMIT}`,
    // Última compra de lentes há ~1 ano (330 a 400 dias): a receita costuma vencer.
    prisma.$queryRaw<{ id: string; name: string; phone: string | null; store: string | null; base: string }[]>`
      WITH lens AS (
        SELECT v."sourceKey", max(v."orderDate") AS last FROM "VmsetSale" v
        WHERE v.type = 'Venda' AND v."sourceKey" IN (${mine}) AND upper(coalesce(v.category, '')) = 'LENTES' GROUP BY 1
      )
      SELECT c.id, c.name, c.phone, c.store, to_char(l.last, 'YYYY-MM-DD') AS base
      FROM lens l JOIN "Contact" c ON c."sourceKey" = l."sourceKey"
      WHERE l.last >= (${today}::date - 400) AND l.last <= (${today}::date - 330) AND ${reachable}
      ORDER BY l.last ASC
      LIMIT ${LIST_LIMIT * 2}`,
    // Receitas registradas no CRM (anexo da conversa) com data de ~1 ano, de clientes dele ou que ele atendeu.
    prisma.$queryRaw<{ id: string; name: string; phone: string | null; store: string | null; base: string }[]>`
      SELECT DISTINCT ON (c.id) c.id, c.name, c.phone, c.store, to_char(coalesce(p."dataReceita", p."createdAt"), 'YYYY-MM-DD') AS base
      FROM "CustomerPrescription" p JOIN "Contact" c ON c.id = p."contactId"
      WHERE coalesce(p."dataReceita", p."createdAt")::date BETWEEN (${today}::date - 400) AND (${today}::date - 330) AND ${reachable}
        AND (c."sourceKey" IN (${mine}) OR EXISTS (SELECT 1 FROM "ChatConversation" cc WHERE cc."contactId" = c.id AND cc."assigneeId" = ${userId}))
      ORDER BY c.id, coalesce(p."dataReceita", p."createdAt") DESC
      LIMIT ${LIST_LIMIT}`,
    prisma.$queryRaw<{ id: string; name: string; phone: string | null; store: string | null; birth: string | null }[]>`
      SELECT c.id, c.name, c.phone, c.store, c."birthDate" AS birth
      FROM "Contact" c WHERE c."sourceKey" IN (${mine}) AND c."birthDate" IS NOT NULL AND ${reachable}`,
    stalledForSeller(userId, variants),
  ]);

  // Receitas: junta as duas fontes por contato (vale a mais recente) e ordena pelo vencimento.
  const due = new Map<string, Person & { vencimento: string }>();
  for (const row of [...lensDue, ...prescriptions]) {
    const expiry = addDays(row.base, 365);
    const current = due.get(row.id);
    if (!current || expiry > current.vencimento) due.set(row.id, { ...person(row), vencimento: expiry });
  }
  const dueList = [...due.values()].sort((a, b) => a.vencimento.localeCompare(b.vencimento));

  // Aniversariantes de segunda a domingo da semana atual.
  const [year, month, day] = today.split("-").map(Number);
  const week = weekKeys({ year, month, day });
  const todayKey = month * 100 + day;
  const birthdays = birthdayPool
    .map((row) => {
      const birth = parseBirthDate(row.birth);
      if (!birth) return null;
      const key = birthdayKey(birth, year);
      const index = week.indexOf(key);
      if (index < 0) return null;
      return { ...person(row), dia: `${String(Math.floor(key / 100)).padStart(2, "0")}-${String(key % 100).padStart(2, "0")}`, hoje: key === todayKey, idade: year - birth.year };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null)
    .sort((a, b) => week.indexOf(Number(a.dia.replace("-", ""))) - week.indexOf(Number(b.dia.replace("-", ""))) || a.nome.localeCompare(b.nome))
    .slice(0, LIST_LIMIT);

  return {
    reactivate: {
      total: reactivate[0]?.total ?? 0,
      items: reactivate.map((row) => ({ ...person(row), ultimaCompra: row.last, gasto: round(row.spent) })),
    },
    prescriptions: { total: dueList.length, items: dueList.slice(0, LIST_LIMIT) },
    stalled,
    birthdays: { total: birthdays.length, items: birthdays },
  };
}

/** Oportunidades abertas do funil paradas há 3+ dias na etapa, de clientes do vendedor ou de conversas que ele atendeu. */
async function stalledForSeller(userId: string, variants: string[]) {
  const { cards, order } = await readPipeline();
  const now = Date.now();
  const open = cards.filter((card) => card.coluna !== "ganho" && typeof card.contactId === "string");
  const ids = [...new Set(open.map((card) => card.contactId as string))];
  if (ids.length === 0) return { total: 0, items: [] };
  const owned = await prisma.$queryRaw<{ id: string; name: string; phone: string | null; store: string | null }[]>`
    SELECT c.id, c.name, c.phone, c.store FROM "Contact" c
    WHERE c.id = ANY(${ids}::text[]) AND (
      EXISTS (SELECT 1 FROM "VmsetSale" v WHERE v."sourceKey" = c."sourceKey" AND v.type = 'Venda' AND upper(trim(v.seller)) = ANY(${variants}::text[]))
      OR EXISTS (SELECT 1 FROM "ChatConversation" cc WHERE cc."contactId" = c.id AND cc."assigneeId" = ${userId})
    )`;
  const byId = new Map(owned.map((row) => [row.id, row]));
  const title = new Map(order.map((stage) => [stage.id, stage.titulo]));
  const items = open
    .map((card) => {
      const contact = byId.get(card.contactId as string);
      const dias = daysSince(card.entrouEmEtapaEm ?? card.abertaEm, now);
      if (!contact || dias === null || dias < STALLED_DAYS) return null;
      return {
        ...person(contact),
        etapa: title.get(card.coluna) ?? card.coluna,
        dias,
        valor: round(cardValue(card)),
        interesse: card.produtoInteresse || card.titulo || null,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null)
    .sort((a, b) => b.dias - a.dias);
  return { total: items.length, items: items.slice(0, LIST_LIMIT) };
}

/* ----------------------------------------------------------------------------- gerente / admin */

async function storeInsights(stores: number[] | null, filter: Prisma.Sql, monthInput: string | null) {
  const month = goalMonthKey(monthInput);
  const today = brDay();
  const isCurrent = today.startsWith(month);
  const cut = isCurrent ? Number(today.slice(8, 10)) : 31;
  const prev = shiftMonth(month, -1);
  const lastYear = shiftMonth(month, -12);
  const start = `${month}-01`;
  const end = `${shiftMonth(month, 1)}-01`;

  const period = (m: string) => Prisma.sql`"orderDate" >= ${`${m}-01`}::date AND "orderDate" < ${`${shiftMonth(m, 1)}-01`}::date AND ${filter}`;
  const sums = (m: string) => prisma.$queryRaw<{ toDate: number; full: number; orders: number }[]>`
    SELECT coalesce(sum(amount) FILTER (WHERE extract(day FROM "orderDate") <= ${cut}), 0)::float8 AS "toDate",
      coalesce(sum(amount), 0)::float8 AS full,
      count(DISTINCT "orderNumber") FILTER (WHERE extract(day FROM "orderDate") <= ${cut})::int AS orders
    FROM "VmsetSale" WHERE ${period(m)}`;
  const where = Prisma.sql`"orderDate" >= ${start}::date AND "orderDate" < ${end}::date AND ${filter}`;

  const [current, previous, yearAgo, categories, discounts, service, funnel] = await Promise.all([
    sums(month),
    sums(prev),
    sums(lastYear),
    prisma.$queryRaw<{ name: string; amount: number }[]>`
      SELECT coalesce(nullif(upper(trim(category)), ''), 'OUTROS') AS name, coalesce(sum(amount), 0)::float8 AS amount
      FROM "VmsetSale" WHERE ${where} GROUP BY 1 ORDER BY 2 DESC`,
    prisma.$queryRaw<{ seller: string; amount: number; discount: number }[]>`
      SELECT max(trim(seller)) AS seller, coalesce(sum(amount), 0)::float8 AS amount, coalesce(sum(discount), 0)::float8 AS discount
      FROM "VmsetSale" WHERE ${where} AND coalesce(trim(seller), '') <> '' GROUP BY upper(trim(seller))`,
    serviceByAgent(stores),
    funnelForStores(stores),
  ]);

  const pick = (rows: { toDate: number; full: number; orders: number }[]) => ({ toDate: round(rows[0]?.toDate ?? 0), full: round(rows[0]?.full ?? 0), orders: rows[0]?.orders ?? 0 });
  const total = categories.reduce((sum, row) => sum + row.amount, 0);
  return {
    month,
    compare: { cutDay: isCurrent ? cut : null, current: pick(current), previousMonth: { month: prev, ...pick(previous) }, lastYear: { month: lastYear, ...pick(yearAgo) } },
    mix: {
      categories: categories.filter((row) => row.amount > 0).map((row) => ({ name: row.name, amount: round(row.amount), share: total ? round((row.amount / total) * 100) : 0 })),
      sellers: discounts
        .filter((row) => row.amount > 0)
        .map((row) => ({ name: row.seller, amount: round(row.amount), discount: round(row.discount), rate: round((row.discount / (row.amount + row.discount)) * 100) }))
        .sort((a, b) => b.rate - a.rate),
    },
    service,
    funnel,
  };
}

/** Atendentes das lojas do recorte (todos para admin sem loja). */
async function agentsFor(stores: number[] | null) {
  const agents = await prisma.chatAgent.findMany({ where: { user: { banned: false } }, select: { userId: true, stores: true, store: true, user: { select: { name: true } } } });
  return agents.filter((agent) => !stores || [agent.store, ...agent.stores].some((value) => {
    const store = toStore(value);
    return store !== null && stores.includes(store);
  }));
}

/** Últimos 7 dias: tempo mediano até responder o cliente, conversas abertas e conversas aguardando resposta há 15+ min. */
async function serviceByAgent(stores: number[] | null) {
  const agents = await agentsFor(stores);
  if (agents.length === 0) return [];
  const ids = agents.map((agent) => agent.userId);
  const [response, open] = await Promise.all([
    prisma.$queryRaw<{ uid: string; median: number | null; replies: number }[]>`
      WITH m AS (
        SELECT c."assigneeId" AS uid, msg.author, msg."createdAt",
          lead(msg.author) OVER w AS next_author, lead(msg."createdAt") OVER w AS next_at
        FROM "ChatConversation" c JOIN "ChatMessage" msg ON msg."conversationId" = c.id
        WHERE c."assigneeId" = ANY(${ids}::text[]) AND c."lastMessageAt" >= now() - interval '7 days'
          AND msg."createdAt" >= now() - interval '7 days' AND msg.internal = false AND msg."deletedAt" IS NULL
          AND msg.author IN ('customer', 'agent')
        WINDOW w AS (PARTITION BY msg."conversationId" ORDER BY msg."createdAt")
      )
      SELECT uid, (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM next_at - "createdAt")) / 60)::float8 AS median,
        count(*)::int AS replies
      FROM m WHERE author = 'customer' AND next_author = 'agent' GROUP BY uid`,
    prisma.$queryRaw<{ uid: string; open: number; waiting: number }[]>`
      SELECT c."assigneeId" AS uid, count(*)::int AS open,
        count(*) FILTER (WHERE last.author = 'customer' AND last."createdAt" < now() - interval '15 minutes')::int AS waiting
      FROM "ChatConversation" c
      LEFT JOIN LATERAL (
        SELECT m.author, m."createdAt" FROM "ChatMessage" m
        WHERE m."conversationId" = c.id AND m.internal = false AND m.author IN ('customer', 'agent')
        ORDER BY m."createdAt" DESC LIMIT 1
      ) last ON true
      WHERE c."assigneeId" = ANY(${ids}::text[]) AND c.status = 'in_progress'
      GROUP BY 1`,
  ]);
  const replies = new Map(response.map((row) => [row.uid, row]));
  const opened = new Map(open.map((row) => [row.uid, row]));
  return agents
    .map((agent) => ({
      userId: agent.userId,
      name: agent.user.name,
      medianMinutes: replies.get(agent.userId)?.median != null ? round(replies.get(agent.userId)!.median as number) : null,
      replies: replies.get(agent.userId)?.replies ?? 0,
      open: opened.get(agent.userId)?.open ?? 0,
      waiting: opened.get(agent.userId)?.waiting ?? 0,
    }))
    .filter((row) => row.replies > 0 || row.open > 0)
    .sort((a, b) => b.waiting - a.waiting || (b.medianMinutes ?? 0) - (a.medianMinutes ?? 0));
}

/** Funil de vendas das lojas: cards por etapa (quantidade e valor) e, por atendente da conversa, abertas x ganhas. */
async function funnelForStores(stores: number[] | null) {
  const { cards, order } = await readPipeline();
  const contactIds = [...new Set(cards.map((card) => card.contactId).filter((id): id is string => typeof id === "string"))];
  const conversationIds = [...new Set(cards.map((card) => card.conversationId).filter((id): id is string => typeof id === "string"))];
  const [contacts, conversations, agents] = await Promise.all([
    contactIds.length ? prisma.contact.findMany({ where: { id: { in: contactIds } }, select: { id: true, store: true } }) : [],
    conversationIds.length ? prisma.chatConversation.findMany({ where: { id: { in: conversationIds } }, select: { id: true, assigneeId: true, assignee: { select: { name: true } } } }) : [],
    stores ? agentsFor(stores) : Promise.resolve(null),
  ]);
  const contactStore = new Map(contacts.map((row) => [row.id, toStore(row.store)]));
  const assignee = new Map(conversations.map((row) => [row.id, row]));
  const storeAgents = agents ? new Set(agents.map((agent) => agent.userId)) : null;

  const visible = cards.filter((card) => {
    if (!stores) return true;
    const store = card.contactId ? contactStore.get(card.contactId) : null;
    if (store != null && stores.includes(store)) return true;
    const owner = card.conversationId ? assignee.get(card.conversationId)?.assigneeId : null;
    return !!owner && !!storeAgents?.has(owner);
  });

  const stages = order.map((stage) => {
    const inStage = visible.filter((card) => card.coluna === stage.id);
    return { id: stage.id, title: stage.titulo, count: inStage.length, value: round(inStage.reduce((sum, card) => sum + cardValue(card), 0)) };
  });
  const bySeller = new Map<string, { name: string; open: number; won: number; wonValue: number }>();
  for (const card of visible) {
    const owner = card.conversationId ? assignee.get(card.conversationId) : undefined;
    const name = owner?.assignee?.name ?? "Sem atendente";
    const entry = bySeller.get(name) ?? { name, open: 0, won: 0, wonValue: 0 };
    if (card.coluna === "ganho") {
      entry.won += 1;
      entry.wonValue += cardValue(card);
    } else entry.open += 1;
    bySeller.set(name, entry);
  }
  return {
    stages,
    sellers: [...bySeller.values()]
      .map((row) => ({ ...row, wonValue: round(row.wonValue), rate: row.open + row.won ? round((row.won / (row.open + row.won)) * 100) : 0 }))
      .sort((a, b) => b.won - a.won || b.open - a.open),
  };
}
