import "server-only";
import { prisma } from "@/lib/prisma";
import { cached } from "@/lib/cache";
import { brDay } from "@/lib/br-time";
import { matchesBirthday, parseBirthDate, type BirthParts } from "@/lib/birthday";
import { blockedDigitVariants } from "@/lib/chat/blocked";
import { bulkCampaignId, getBulkJob, listBulkJobs, toView, type BulkJob } from "@/lib/bulk-dispatch";
import { getMetaPricing, priceFor } from "@/lib/meta-pricing";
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
    SELECT item->>'contactId' AS "contactId", max(job.value->>'createdAt') AS at
    FROM "CrmWorkspaceData" job, jsonb_array_elements(job.value->'items') item
    WHERE job.key LIKE 'bulk-job:%'
      AND job.value->>'stageName' LIKE ${`${BIRTHDAY_DISPATCH_PREFIX}%`}
      AND job.value->>'createdAt' >= ${since}
      AND item->>'status' IN ('PENDING', 'SENDING', 'SENT')
      -- Recusado pela Meta depois de aceito (ex.: 131047 fora da janela de 24 h): não conta como parabenizado.
      AND NOT EXISTS (
        SELECT 1 FROM "CampaignMessage" cm
        WHERE cm."campaignId" = 'bulk:' || substr(job.key, 10) AND cm.status = 'failed' AND cm."contactId" = item->>'contactId'
      )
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

/** Situação de cada pessoa no disparo (a mais avançada que a Meta informou). */
export type BirthdayRecipientStatus = "pending" | "sent" | "delivered" | "read" | "replied" | "failed" | "cancelled";

export type BirthdayRecipient = {
  contactId: string;
  name: string;
  phone: string;
  status: BirthdayRecipientStatus;
  error: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  repliedAt: string | null;
  /** Primeira mensagem do cliente depois do envio (texto ou indicação de mídia). */
  reply: string | null;
  conversationId: string | null;
};

const REPLY_WINDOW_MS = 7 * 86_400_000;
const lastDigits = (phone: string) => phone.replace(/\D/g, "").slice(-8);

/** Um disparo de aniversário com o resumo e a lista de pessoas (status individual, falha e resposta). */
export async function birthdayDispatchDetail(jobId: string): Promise<{ dispatch: BirthdayDispatch; recipients: BirthdayRecipient[] } | null> {
  // A aba Disparos lista os envios de aniversário de toda a equipe: o detalhe segue a mesma regra (só lotes "Aniversariantes…").
  const job = await getBulkJob(jobId, "", true);
  if (!job || !job.stageName.startsWith(BIRTHDAY_DISPATCH_PREFIX)) return null;
  const campaignId = bulkCampaignId(job.id);
  const [pricing, grouped, messages] = await Promise.all([
    getMetaPricing(),
    prisma.campaignMessage.groupBy({ by: ["campaignId", "status"], where: { campaignId }, _count: { _all: true } }),
    prisma.campaignMessage.findMany({
      where: { campaignId },
      select: { contactId: true, phone: true, status: true, sentAt: true, deliveredAt: true, readAt: true, repliedAt: true, failureReason: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const byContact = new Map<string, (typeof messages)[number]>();
  const byPhone = new Map<string, (typeof messages)[number]>();
  for (const message of messages) {
    if (message.contactId) byContact.set(message.contactId, message);
    byPhone.set(lastDigits(message.phone), message);
  }

  // Respostas: primeira mensagem do cliente depois do envio, em até 7 dias (uma consulta para o lote todo).
  const repliedIds = messages.filter((message) => message.repliedAt && message.contactId).map((message) => message.contactId!);
  const since = messages.reduce<Date | null>((min, message) => (message.sentAt && (!min || message.sentAt < min) ? message.sentAt : min), null);
  const inbound = repliedIds.length && since
    ? await prisma.chatMessage.findMany({
      where: { author: "customer", deletedAt: null, createdAt: { gte: since }, conversation: { contactId: { in: repliedIds } } },
      select: { text: true, transcription: true, attachment: true, metaMedia: true, createdAt: true, conversationId: true, conversation: { select: { contactId: true } } },
      orderBy: { createdAt: "asc" },
      take: 2000,
    })
    : [];
  const conversations = job.items.length
    ? await prisma.chatConversation.findMany({
      where: { contactId: { in: job.items.map((item) => item.contactId).filter(Boolean) } },
      select: { id: true, contactId: true, updatedAt: true },
      orderBy: { updatedAt: "desc" },
    })
    : [];
  const conversationOf = new Map<string, string>();
  for (const row of conversations) if (!conversationOf.has(row.contactId)) conversationOf.set(row.contactId, row.id);

  const replyOf = (contactId: string, sentAt: Date | null) => {
    if (!sentAt) return null;
    const limit = sentAt.getTime() + REPLY_WINDOW_MS;
    const found = inbound.find((row) => row.conversation.contactId === contactId && row.createdAt >= sentAt && row.createdAt.getTime() <= limit);
    if (!found) return null;
    const text = (found.text || found.transcription || "").trim();
    return { text: text || (found.attachment || found.metaMedia ? "[mídia enviada]" : "[mensagem sem texto]"), conversationId: found.conversationId };
  };

  const iso = (value: Date | null) => value?.toISOString() ?? null;
  const recipients: BirthdayRecipient[] = job.items.map((item) => {
    const message = (item.contactId ? byContact.get(item.contactId) : undefined) ?? byPhone.get(lastDigits(item.telefone));
    let status: BirthdayRecipientStatus;
    if (item.status === "PENDING" || item.status === "SENDING") status = "pending";
    else if (item.status === "CANCELLED") status = "cancelled";
    else if (item.status === "FAILED" || message?.status === "failed") status = "failed";
    else if (message?.status === "replied" || message?.repliedAt) status = "replied";
    else if (message?.status === "read" || message?.readAt) status = "read";
    else if (message?.status === "delivered" || message?.deliveredAt) status = "delivered";
    else status = "sent";
    const reply = status === "replied" ? replyOf(item.contactId, message?.sentAt ?? null) : null;
    return {
      contactId: item.contactId,
      name: item.nome || item.telefone,
      phone: item.telefone,
      status,
      error: status === "failed" ? message?.failureReason ?? item.error ?? "Falha no envio" : null,
      sentAt: iso(message?.sentAt ?? null),
      deliveredAt: iso(message?.deliveredAt ?? null),
      readAt: iso(message?.readAt ?? null),
      repliedAt: iso(message?.repliedAt ?? null),
      reply: reply?.text ?? null,
      conversationId: reply?.conversationId ?? conversationOf.get(item.contactId) ?? null,
    };
  });
  return { dispatch: summarize(job, tally(grouped).get(campaignId), pricing), recipients };
}
