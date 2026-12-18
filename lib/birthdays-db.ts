import "server-only";
import { prisma } from "@/lib/prisma";
import { cached } from "@/lib/cache";
import { brDay } from "@/lib/br-time";
import { matchesBirthday, parseBirthDate, type BirthParts } from "@/lib/birthday";
import { blockedDigitVariants } from "@/lib/chat/blocked";
import { bulkCampaignId, getBulkJob, listBulkJobs, toView, type BulkJob } from "@/lib/bulk-dispatch";
import { getMetaPricing, priceFor } from "@/lib/meta-pricing";
import { listTemplates } from "@/lib/meta-whatsapp";
import { BIRTHDAY_COOLDOWN_DAYS, BIRTHDAY_DISPATCH_PREFIX, periodMatcher, toBirthdayRow, type BirthdayContact, type BirthdayPeriod, type BirthdayRow } from "@/lib/birthdays";

const isoDay = (parts: BirthParts) => `${parts.year}-${parts.month}-${parts.day}`;

/** Hoje no fuso de Brasília, em partes. */
export function brTodayParts(): BirthParts {
  const [year, month, day] = brDay().split("-").map(Number);
  return { year, month, day };
}

/**
 * Contatos que fazem aniversário na semana ou no mês de hoje (ou no período escolhido). A data é texto em formatos
 * variados: a regra roda sobre os ~28 mil textos distintos (lib/birthday.ts) e o banco só compara igualdade.
 * Cache curto (dados do dia).
 */
async function birthdayContacts(today: BirthParts, period?: BirthdayPeriod | null): Promise<BirthdayContact[]> {
  const key = `aniversariantes:contatos:${isoDay(today)}${period ? `:${isoDay(period.from)}_${isoDay(period.to)}` : ""}`;
  const inPeriod = period ? periodMatcher(period) : null;
  return cached(key, 300, async () => {
    const texts = (await prisma.$queryRaw<{ b: string }[]>`SELECT DISTINCT "birthDate" AS b FROM "Contact" WHERE "birthDate" <> ''`).map((row) => row.b);
    const matching = texts.filter((value) => {
      if (matchesBirthday(value, "this_month", today) || matchesBirthday(value, "this_week", today)) return true;
      const birth = inPeriod ? parseBirthDate(value) : null;
      return !!birth && birth.year <= today.year && !!inPeriod?.(birth);
    });
    if (!matching.length) return [];
    return prisma.$queryRaw<BirthdayContact[]>`
      SELECT id, name, phone, store, "birthDate", "marketingOptOut", "invalidWhatsApp"
      FROM "Contact" WHERE "birthDate" = ANY(${matching}::text[])`;
  });
}

/**
 * Último envio de aniversário por contato nos últimos dias da trava: lotes de envio (bulk-job:*) cujo nome começa
 * com "Aniversariantes", itens na fila, enviando ou enviados (falha não conta).
 */
export async function recentBirthdaySends(contactIds?: string[]): Promise<Map<string, string>> {
  const since = new Date(Date.now() - BIRTHDAY_COOLDOWN_DAYS * 86_400_000).toISOString();
  const rows = await prisma.$queryRaw<{ contactId: string; at: string }[]>`
    -- Cada lote é lido uma vez só (o JSON inteiro era reaberto para cada contato) e as falhas saem numa consulta única.
    WITH jobs AS MATERIALIZED (
      SELECT 'bulk:' || substr(job.key, 10) AS campaign, job.value->>'createdAt' AS at, job.value->'items' AS items
      FROM "CrmWorkspaceData" job
      WHERE job.key LIKE 'bulk-job:%'
        AND job.value->>'stageName' LIKE ${`${BIRTHDAY_DISPATCH_PREFIX}%`}
        AND job.value->>'createdAt' >= ${since}
    ), sent AS MATERIALIZED (
      SELECT jobs.campaign, jobs.at, item->>'contactId' AS contact
      FROM jobs, jsonb_array_elements(jobs.items) item
      WHERE item->>'status' IN ('PENDING', 'SENDING', 'SENT')
    ), failed AS MATERIALIZED (
      -- Recusado pela Meta depois de aceito (ex.: 131047 fora da janela de 24 h): não conta como parabenizado.
      SELECT DISTINCT cm."campaignId" AS campaign, cm."contactId" AS contact
      FROM "CampaignMessage" cm
      WHERE cm.status = 'failed' AND cm."campaignId" IN (SELECT campaign FROM jobs)
    )
    SELECT sent.contact AS "contactId", max(sent.at) AS at
    FROM sent LEFT JOIN failed ON failed.campaign = sent.campaign AND failed.contact = sent.contact
    WHERE failed.campaign IS NULL
    GROUP BY 1`;
  const wanted = contactIds ? new Set(contactIds) : null;
  return new Map(rows.filter((row) => row.contactId && (!wanted || wanted.has(row.contactId))).map((row) => [row.contactId, row.at]));
}

const isBlocked = (phone: string | null, blocked: Map<string, string>) => {
  const digits = (phone ?? "").replace(/\D/g, "");
  return !!digits && blocked.has(digits);
};

/** Linhas da página (semana + mês de hoje + período escolhido) com a situação de envio de cada contato. */
export async function birthdayRows(today: BirthParts = brTodayParts(), period?: BirthdayPeriod | null): Promise<BirthdayRow[]> {
  const [contacts, blocked, sent] = await Promise.all([birthdayContacts(today, period), blockedDigitVariants(), recentBirthdaySends()]);
  const inPeriod = period ? periodMatcher(period) : undefined;
  return contacts.flatMap((contact) => {
    const row = toBirthdayRow(contact, today, { blocked: isBlocked(contact.phone, blocked), sentAt: sent.get(contact.id) ?? null }, inPeriod);
    return row ? [row] : [];
  });
}

/** Trava no servidor: dos ids pedidos, só os que ainda podem receber (número bloqueado ou já parabenizado ficam de fora). */
export async function birthdayEligibleIds(contactIds: string[]) {
  const [blocked, sent, contacts] = await Promise.all([
    blockedDigitVariants(),
    recentBirthdaySends(contactIds),
    prisma.contact.findMany({ where: { id: { in: contactIds } }, select: { id: true, phone: true } }),
  ]);
  return contacts.filter((contact) => !isBlocked(contact.phone, blocked) && !sent.has(contact.id)).map((contact) => contact.id);
}

export type BirthdayDispatch = {
  id: string;
  name: string;
  createdAt: string;
  finishedAt: string | null;
  userName: string;
  templateName: string | null;
  templateCategory: string | null;
  status: "running" | "paused" | "completed" | "cancelled";
  total: number;
  pending: number;
  sent: number;
  delivered: number;
  read: number;
  replied: number;
  failed: number;
  /** R$: estimado = destinatários × tarifa da categoria; real = entregues × tarifa (mesma regra de /campanhas). */
  cost: { unit: number; estimated: number; real: number };
};

const money = (value: number) => Math.round(value * 100) / 100;

/** Histórico dos envios de aniversário (lotes "Aniversariantes…"), do mais recente, com funil e custo na Meta. */
export async function birthdayDispatches(userId: string): Promise<BirthdayDispatch[]> {
  const jobs = (await listBulkJobs({ userId, all: true })).filter((job) => job.stageName.startsWith(BIRTHDAY_DISPATCH_PREFIX));
  if (!jobs.length) return [];
  const [pricing, grouped] = await Promise.all([
    getMetaPricing(),
    prisma.campaignMessage.groupBy({ by: ["campaignId", "status"], where: { campaignId: { in: jobs.map((job) => bulkCampaignId(job.id)) } }, _count: { _all: true } }),
  ]);
  const stats = tally(grouped);
  return jobs.map((job) => summarize(job, stats.get(bulkCampaignId(job.id)), pricing));
}

type Funnel = { sent: number; delivered: number; read: number; replied: number; failed: number };

/** Status cumulativo por lote: quem leu também foi entregue e enviado. */
function tally(grouped: { campaignId: string; status: string; _count: { _all: number } }[]) {
  const stats = new Map<string, Funnel>();
  for (const row of grouped) {
    const item = stats.get(row.campaignId) ?? { sent: 0, delivered: 0, read: 0, replied: 0, failed: 0 };
    const count = row._count._all;
    if (row.status === "failed") item.failed += count;
    if (["sent", "delivered", "read", "replied"].includes(row.status)) item.sent += count;
    if (["delivered", "read", "replied"].includes(row.status)) item.delivered += count;
    if (["read", "replied"].includes(row.status)) item.read += count;
    if (row.status === "replied") item.replied += count;
    stats.set(row.campaignId, item);
  }
  return stats;
}

function summarize(job: BulkJob, metric: Funnel | undefined, pricing: Awaited<ReturnType<typeof getMetaPricing>>): BirthdayDispatch {
  const view = toView(job);
  const unit = priceFor(pricing, view.templateCategory);
  return {
    id: job.id,
    name: job.stageName,
    createdAt: job.createdAt,
    finishedAt: job.finishedAt ?? null,
    userName: job.userName ?? "",
    templateName: view.templateName,
    templateCategory: view.templateCategory,
    status: job.status,
    total: job.total,
    pending: view.pending,
    sent: Math.max(job.sent, metric?.sent ?? 0),
    delivered: metric?.delivered ?? 0,
    read: metric?.read ?? 0,
    replied: metric?.replied ?? 0,
    failed: Math.max(job.failed, metric?.failed ?? 0),
    cost: { unit, estimated: money(job.total * unit), real: money((metric?.delivered ?? 0) * unit) },
  };
}

/**
 * Um disparo de aniversário para o modal de detalhes (o mesmo de /campanhas): resumo/funil, custo e conteúdo enviado.
 * Os destinatários vêm de /api/campaigns/bulk:<id>/recipients, a mesma lista das campanhas.
 */
export async function birthdayDispatchDetail(jobId: string): Promise<{ dispatch: BirthdayDispatch; content: BirthdayDispatchContent } | null> {
  // A aba Disparos lista os envios de aniversário de toda a equipe: o detalhe segue a mesma regra (só lotes "Aniversariantes…").
  const job = await getBulkJob(jobId, "", true);
  if (!job || !job.stageName.startsWith(BIRTHDAY_DISPATCH_PREFIX)) return null;
  const campaignId = bulkCampaignId(job.id);
  const [pricing, grouped] = await Promise.all([
    getMetaPricing(),
    prisma.campaignMessage.groupBy({ by: ["campaignId", "status"], where: { campaignId }, _count: { _all: true } }),
  ]);
  // Conteúdo enviado: texto livre do lote ou o corpo do modelo aprovado na Meta (o lote guarda só nome e idioma).
  const template = job.template
    ? (await listTemplates().catch(() => [])).find((item) => item.name === job.template?.name && item.language === job.template?.language) ?? null
    : null;
  const content: BirthdayDispatchContent = {
    text: job.text?.trim() || template?.body || "",
    templateName: job.template?.name ?? null,
    templateLanguage: job.template?.language ?? null,
    headerImageUrl: template?.headerImageUrl ?? null,
    attachments: job.attachments?.length ?? 0,
  };
  return { dispatch: summarize(job, tally(grouped).get(campaignId), pricing), content };
}

export type BirthdayDispatchContent = { text: string; templateName: string | null; templateLanguage: string | null; headerImageUrl: string | null; attachments: number };
