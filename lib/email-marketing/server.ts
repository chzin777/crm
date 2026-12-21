import { createHmac, timingSafeEqual } from "node:crypto";
import { Resend } from "resend";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { publicBaseUrl } from "@/lib/tracked-links";
import { reportError } from "@/lib/monitoring/error-reporter";
import { ensureUnsubscribe, htmlToText, isValidEmail, normalizeEmail, parseDesign, personalize, renderEmailHtml } from "@/lib/email-marketing/blocks";
import { computeUsage, usageWindow, type EmailUsage } from "@/lib/email-marketing/limits";

/** E-mail marketing: fila de envio pelo Resend (respeitando a cota), descadastro e rastreio pelo webhook. */

export class EmailMarketingError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

// ---------------------------------------------------------------- Resend / remetente

function resendClient() {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new EmailMarketingError("RESEND_API_KEY não está configurada no servidor.", 503);
  return new Resend(apiKey);
}

/** Endereço do remetente: EMAIL_MARKETING_FROM (se houver) ou o RESEND_FROM do sistema. */
function senderAddress() {
  const raw = process.env.EMAIL_MARKETING_FROM || process.env.RESEND_FROM || "";
  const match = /<([^>]+)>/.exec(raw);
  const address = (match ? match[1] : raw).trim();
  const name = match ? raw.slice(0, match.index).trim().replace(/^"|"$/g, "") : "";
  if (!address) throw new EmailMarketingError("RESEND_FROM (ou EMAIL_MARKETING_FROM) não está configurado no servidor.", 503);
  return { address, name };
}

export function senderPreview() {
  try {
    const sender = senderAddress();
    return { address: sender.address, name: sender.name || "Óticas Brasil" };
  } catch {
    return { address: "", name: "Óticas Brasil" };
  }
}

function fromHeader(fromName: string) {
  const sender = senderAddress();
  const name = (fromName.trim() || sender.name || "Óticas Brasil").replace(/[<>"]/g, "");
  return `${name} <${sender.address}>`;
}

// ---------------------------------------------------------------- descadastro

const unsubscribeSecret = () => {
  const secret = process.env.EMAIL_UNSUBSCRIBE_SECRET || process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new EmailMarketingError("BETTER_AUTH_SECRET não configurado.", 503);
  return secret;
};
const sign = (email: string) => createHmac("sha256", unsubscribeSecret()).update(`unsub:${email}`).digest("base64url").slice(0, 32);

export function unsubscribeToken(email: string) {
  const normalized = normalizeEmail(email);
  return `${Buffer.from(normalized).toString("base64url")}.${sign(normalized)}`;
}

/** E-mail do token, ou null se o token não confere. */
export function verifyUnsubscribeToken(token: string) {
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) return null;
  let email = "";
  try {
    email = normalizeEmail(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  const expected = Buffer.from(sign(email));
  const received = Buffer.from(signature);
  if (!isValidEmail(email) || expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
  return email;
}

export const unsubscribeUrl = (email: string) => `${publicBaseUrl()}/e/sair?t=${encodeURIComponent(unsubscribeToken(email))}`;
const oneClickUrl = (email: string) => `${publicBaseUrl()}/api/email/unsubscribe?t=${encodeURIComponent(unsubscribeToken(email))}`;

/** Marca todos os contatos com o e-mail como descadastrados do e-mail marketing. */
export async function unsubscribeEmail(email: string) {
  const normalized = normalizeEmail(email);
  await prisma.$executeRaw`UPDATE "Contact" SET "emailOptOut" = true, "emailOptOutAt" = now() WHERE lower(btrim(email)) = ${normalized} AND "emailOptOut" = false`;
  // Quem ainda está na fila de campanhas em andamento não recebe mais.
  await prisma.emailSend.updateMany({ where: { email: normalized, status: "queued" }, data: { status: "skipped", failureReason: "Descadastrado" } });
}

// ---------------------------------------------------------------- cota

export async function getEmailUsage(now = new Date()): Promise<EmailUsage> {
  const { monthStart, dayStart } = usageWindow(now);
  const [month, today] = await Promise.all([
    prisma.emailSend.count({ where: { sentAt: { gte: monthStart } } }),
    prisma.emailSend.count({ where: { sentAt: { gte: dayStart } } }),
  ]);
  // Envios de teste também gastam a cota do Resend.
  const tests = await readTestCounter();
  const monthKey = monthStart.toISOString().slice(0, 7);
  const dayKey = dayStart.toISOString().slice(0, 10);
  return computeUsage(month + (tests.month === monthKey ? tests.monthCount : 0), today + (tests.day === dayKey ? tests.dayCount : 0), now);
}

type TestCounter = { month: string; monthCount: number; day: string; dayCount: number };
const TEST_COUNTER_KEY = "email-marketing:test-sends";

async function readTestCounter(): Promise<TestCounter> {
  const row = await prisma.crmWorkspaceData.findUnique({ where: { key: TEST_COUNTER_KEY }, select: { value: true } });
  const value = (row?.value ?? {}) as Partial<TestCounter>;
  return { month: value.month ?? "", monthCount: Number(value.monthCount) || 0, day: value.day ?? "", dayCount: Number(value.dayCount) || 0 };
}

async function bumpTestCounter(count: number) {
  const { monthStart, dayStart } = usageWindow();
  const monthKey = monthStart.toISOString().slice(0, 7);
  const dayKey = dayStart.toISOString().slice(0, 10);
  const current = await readTestCounter();
  const next: TestCounter = {
    month: monthKey,
    monthCount: (current.month === monthKey ? current.monthCount : 0) + count,
    day: dayKey,
    dayCount: (current.day === dayKey ? current.dayCount : 0) + count,
  };
  await prisma.crmWorkspaceData.upsert({
    where: { key: TEST_COUNTER_KEY },
    create: { key: TEST_COUNTER_KEY, value: next as unknown as Prisma.InputJsonValue },
    update: { value: next as unknown as Prisma.InputJsonValue },
  });
}

// ---------------------------------------------------------------- conteúdo

type ContentSource = { mode: string; design: unknown; html: string; subject: string; preheader: string; name: string };

/** HTML final (com o rodapé de descadastro garantido), antes da troca das variáveis. */
export function campaignHtml(source: ContentSource) {
  const html = source.mode === "html" ? source.html : renderEmailHtml(parseDesign(source.design), { preheader: source.preheader, title: source.subject || source.name });
  return ensureUnsubscribe(html);
}

function buildMessage(source: ContentSource & { fromName: string; replyTo: string }, html: string, recipient: { email: string; name: string; city?: string | null }, tags: { name: string; value: string }[]) {
  const data = { nome: recipient.name, email: recipient.email, cidade: recipient.city ?? "", unsubscribeUrl: unsubscribeUrl(recipient.email) };
  const body = personalize(html, data, true);
  return {
    from: fromHeader(source.fromName),
    to: [recipient.email],
    subject: personalize(source.subject, data, false).slice(0, 250),
    html: body,
    text: htmlToText(body),
    ...(source.replyTo && isValidEmail(source.replyTo) ? { replyTo: source.replyTo } : {}),
    headers: {
      "List-Unsubscribe": `<${oneClickUrl(recipient.email)}>, <mailto:${senderAddress().address}?subject=descadastrar>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
    tags,
  };
}

/** Envia o e-mail de teste (variáveis com os dados do próprio usuário). */
export async function sendTestEmail(campaignId: string, to: string[], userName: string) {
  const campaign = await prisma.emailCampaign.findUnique({ where: { id: campaignId } });
  if (!campaign) throw new EmailMarketingError("Campanha não encontrada.", 404);
  if (!campaign.subject.trim()) throw new EmailMarketingError("Preencha o assunto antes de testar.");
  const emails = [...new Set(to.map(normalizeEmail))].filter(isValidEmail).slice(0, 5);
  if (emails.length === 0) throw new EmailMarketingError("Informe pelo menos um e-mail válido.");
  const usage = await getEmailUsage();
  if (usage.monthly - usage.sentMonth < emails.length || usage.daily - usage.sentToday < emails.length) throw new EmailMarketingError("Limite de envios do plano atingido. Tente de novo quando a cota renovar.", 429);
  const html = campaignHtml(campaign);
  const resend = resendClient();
  const { error } = await resend.batch.send(emails.map((email) => ({
    ...buildMessage({ ...campaign, subject: `[TESTE] ${campaign.subject}` }, html, { email, name: userName }, [{ name: "kind", value: "test" }]),
  })));
  if (error) throw new EmailMarketingError(`O Resend recusou o envio: ${error.message}`, 502);
  await bumpTestCounter(emails.length);
  return emails.length;
}

// ---------------------------------------------------------------- público

export type AudienceInput =
  | { kind: "all"; limit?: number }
  | { kind: "contacts"; contactIds: string[]; label?: string; limit?: number }
  | { kind: "emails"; emails: string[]; limit?: number };

export type AudienceSummary = { total: number; valid: number; invalid: number; optedOut: number; bounced: number; duplicates: number; selected: number };

type Candidate = { contactId: string | null; email: string; name: string };

const SUPPRESSED_STATUSES = ["bounced", "complained"];

async function resolveCandidates(input: AudienceInput): Promise<{ candidates: Candidate[]; total: number; invalid: number; optedOutRaw: number }> {
  if (input.kind === "all") {
    const rows = await prisma.$queryRaw<{ id: string; name: string; email: string; blocked: boolean }[]>`
      SELECT id, name, lower(btrim(email)) AS email, ("emailOptOut" OR "marketingOptOut") AS blocked
      FROM "Contact"
      WHERE email IS NOT NULL AND btrim(email) <> ''
      ORDER BY "totalSpent" DESC, "updatedAt" DESC`;
    const valid = rows.filter((row) => isValidEmail(row.email));
    return {
      candidates: valid.filter((row) => !row.blocked).map((row) => ({ contactId: row.id, email: row.email, name: row.name })),
      total: rows.length,
      invalid: rows.length - valid.length,
      optedOutRaw: valid.filter((row) => row.blocked).length,
    };
  }
  if (input.kind === "contacts") {
    const ids = [...new Set(input.contactIds)].slice(0, 200_000);
    const rows: { id: string; name: string; email: string | null; emailOptOut: boolean; marketingOptOut: boolean }[] = [];
    for (let index = 0; index < ids.length; index += 10_000) {
      rows.push(...await prisma.contact.findMany({ where: { id: { in: ids.slice(index, index + 10_000) } }, select: { id: true, name: true, email: true, emailOptOut: true, marketingOptOut: true } }));
    }
    const withEmail = rows.map((row) => ({ ...row, email: normalizeEmail(row.email ?? "") }));
    const valid = withEmail.filter((row) => isValidEmail(row.email));
    return {
      candidates: valid.filter((row) => !row.emailOptOut && !row.marketingOptOut).map((row) => ({ contactId: row.id, email: row.email, name: row.name })),
      total: ids.length,
      invalid: ids.length - valid.length,
      optedOutRaw: valid.filter((row) => row.emailOptOut || row.marketingOptOut).length,
    };
  }
  const raw = input.emails.map((line) => line.trim()).filter(Boolean).slice(0, 50_000);
  const parsed = raw.map((line) => {
    // Aceita "email", "Nome <email>" e "email;Nome" / "email,Nome".
    const angle = /^(.*)<([^>]+)>$/.exec(line);
    if (angle) return { email: normalizeEmail(angle[2]), name: angle[1].trim().replace(/^"|"$/g, "") };
    const [first, ...rest] = line.split(/[;,\t]/);
    return { email: normalizeEmail(first), name: rest.join(" ").trim() };
  });
  const valid = parsed.filter((row) => isValidEmail(row.email));
  const contacts = valid.length ? await prisma.$queryRaw<{ id: string; name: string; email: string; blocked: boolean }[]>`
    SELECT DISTINCT ON (lower(btrim(email))) id, name, lower(btrim(email)) AS email, ("emailOptOut" OR "marketingOptOut") AS blocked
    FROM "Contact" WHERE lower(btrim(email)) = ANY(${valid.map((row) => row.email)}::text[])
    ORDER BY lower(btrim(email)), "updatedAt" DESC` : [];
  const byEmail = new Map(contacts.map((row) => [row.email, row]));
  const blocked = valid.filter((row) => byEmail.get(row.email)?.blocked);
  return {
    candidates: valid.filter((row) => !byEmail.get(row.email)?.blocked).map((row) => {
      const contact = byEmail.get(row.email);
      return { contactId: contact?.id ?? null, email: row.email, name: row.name || contact?.name || "" };
    }),
    total: raw.length,
    invalid: raw.length - valid.length,
    optedOutRaw: blocked.length,
  };
}

/** Público final: sem repetidos, descadastrados, nem e-mails que já voltaram (bounce) ou marcaram spam. */
export async function buildAudience(input: AudienceInput): Promise<{ recipients: Candidate[]; summary: AudienceSummary }> {
  const { candidates, total, invalid, optedOutRaw } = await resolveCandidates(input);
  const seen = new Set<string>();
  const unique: Candidate[] = [];
  let duplicates = 0;
  for (const candidate of candidates) {
    if (seen.has(candidate.email)) { duplicates += 1; continue; }
    seen.add(candidate.email);
    unique.push(candidate);
  }
  const suppressed = new Set<string>();
  for (let index = 0; index < unique.length; index += 10_000) {
    const rows = await prisma.emailSend.findMany({ where: { email: { in: unique.slice(index, index + 10_000).map((row) => row.email) }, status: { in: SUPPRESSED_STATUSES } }, select: { email: true }, distinct: ["email"] });
    rows.forEach((row) => suppressed.add(row.email));
  }
  const allowed = unique.filter((row) => !suppressed.has(row.email));
  const limit = input.limit && input.limit > 0 ? Math.floor(input.limit) : undefined;
  const recipients = limit ? allowed.slice(0, limit) : allowed;
  return {
    recipients,
    summary: { total, invalid, optedOut: optedOutRaw, duplicates, bounced: suppressed.size, valid: allowed.length, selected: recipients.length },
  };
}

// ---------------------------------------------------------------- iniciar / controlar

export async function startCampaign(campaignId: string, input: AudienceInput, options: { scheduledAt?: Date | null; audienceLabel: string }) {
  const campaign = await prisma.emailCampaign.findUnique({ where: { id: campaignId } });
  if (!campaign) throw new EmailMarketingError("Campanha não encontrada.", 404);
  if (campaign.status !== "draft") throw new EmailMarketingError("Esta campanha já foi disparada. Duplique para enviar de novo.", 409);
  if (!campaign.subject.trim()) throw new EmailMarketingError("Preencha o assunto do e-mail.");
  const html = campaignHtml(campaign);
  if (html.length > 400_000) throw new EmailMarketingError("O e-mail passou de 400 KB. Use imagens por link (não coladas no HTML).");
  if (options.scheduledAt && options.scheduledAt.getTime() < Date.now() - 60_000) throw new EmailMarketingError("O horário agendado já passou.");
  senderAddress();
  const { recipients, summary } = await buildAudience(input);
  if (recipients.length === 0) throw new EmailMarketingError("Nenhum destinatário válido no público escolhido.");

  // Trava: só sai do rascunho uma vez, mesmo com dois cliques ao mesmo tempo.
  const claimed = await prisma.emailCampaign.updateMany({ where: { id: campaignId, status: "draft" }, data: { status: "preparing" } });
  if (claimed.count === 0) throw new EmailMarketingError("Esta campanha já foi disparada.", 409);
  try {
    for (let index = 0; index < recipients.length; index += 2_000) {
      await prisma.emailSend.createMany({
        data: recipients.slice(index, index + 2_000).map((row) => ({ campaignId, contactId: row.contactId, email: row.email, name: row.name.slice(0, 200) })),
        skipDuplicates: true,
      });
    }
    const scheduled = options.scheduledAt && options.scheduledAt.getTime() > Date.now();
    await prisma.emailCampaign.update({
      where: { id: campaignId },
      data: {
        status: scheduled ? "scheduled" : "sending",
        scheduledAt: scheduled ? options.scheduledAt : null,
        startedAt: scheduled ? null : new Date(),
        audience: { label: options.audienceLabel.slice(0, 500), kind: input.kind, ...summary } as Prisma.InputJsonValue,
        note: null,
      },
    });
  } catch (error) {
    await prisma.emailSend.deleteMany({ where: { campaignId } });
    await prisma.emailCampaign.update({ where: { id: campaignId }, data: { status: "draft" } });
    throw error;
  }
  if (!options.scheduledAt || options.scheduledAt.getTime() <= Date.now()) void runEmailQueue().catch((error) => console.error("[email-marketing] fila:", error));
  return summary;
}

export async function controlCampaign(campaignId: string, action: "pause" | "resume" | "cancel") {
  const campaign = await prisma.emailCampaign.findUnique({ where: { id: campaignId }, select: { status: true } });
  if (!campaign) throw new EmailMarketingError("Campanha não encontrada.", 404);
  if (action === "pause") {
    if (campaign.status !== "sending") throw new EmailMarketingError("Só dá para pausar um envio em andamento.", 409);
    await prisma.emailCampaign.update({ where: { id: campaignId }, data: { status: "paused", note: "Pausada pela equipe." } });
  } else if (action === "resume") {
    if (campaign.status !== "paused") throw new EmailMarketingError("A campanha não está pausada.", 409);
    await prisma.emailCampaign.update({ where: { id: campaignId }, data: { status: "sending", note: null, startedAt: new Date() } });
    void runEmailQueue().catch((error) => console.error("[email-marketing] fila:", error));
  } else {
    if (!["sending", "paused", "scheduled"].includes(campaign.status)) throw new EmailMarketingError("Não há envio para cancelar.", 409);
    await prisma.emailSend.updateMany({ where: { campaignId, status: "queued" }, data: { status: "skipped", failureReason: "Envio cancelado" } });
    await prisma.emailCampaign.update({ where: { id: campaignId }, data: { status: "canceled", finishedAt: new Date(), note: "Cancelada pela equipe." } });
  }
}

// ---------------------------------------------------------------- fila

const BATCH_SIZE = 100; // máximo do batch do Resend
const LOCK_MS = 3 * 60_000;
const STALE_SENDING_MS = 10 * 60_000;
const scope = globalThis as typeof globalThis & { __emailQueueRunning?: boolean };

type ResendError = { name?: string; message?: string; statusCode?: number | null };
const isQuotaError = (error: ResendError) => error.statusCode === 429 || /quota|rate_limit/i.test(error.name ?? "");

/** Uma rodada da fila: agendadas que venceram começam; cada campanha em envio manda o que a cota permite. */
export async function runEmailQueue() {
  if (scope.__emailQueueRunning) return;
  scope.__emailQueueRunning = true;
  try {
    const now = new Date();
    await prisma.emailCampaign.updateMany({ where: { status: "scheduled", scheduledAt: { lte: now } }, data: { status: "sending", startedAt: now } });
    // Envio interrompido no meio (queda/deploy) sem resposta do Resend: não reenvia para não duplicar.
    await prisma.emailSend.updateMany({ where: { status: "sending", updatedAt: { lt: new Date(now.getTime() - STALE_SENDING_MS) } }, data: { status: "failed", failureReason: "Envio interrompido sem confirmação do Resend" } });
    const campaigns = await prisma.emailCampaign.findMany({ where: { status: "sending" }, orderBy: { startedAt: "asc" }, select: { id: true } });
    for (const { id } of campaigns) await runCampaign(id);
  } finally {
    scope.__emailQueueRunning = false;
  }
}

async function runCampaign(campaignId: string) {
  const now = new Date();
  // Trava no banco: uma cor do blue/green por campanha.
  const locked = await prisma.emailCampaign.updateMany({
    where: { id: campaignId, status: "sending", OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
    data: { lockedUntil: new Date(now.getTime() + LOCK_MS) },
  });
  if (locked.count === 0) return;
  try {
    const campaign = await prisma.emailCampaign.findUnique({ where: { id: campaignId } });
    if (!campaign) return;
    const html = campaignHtml(campaign);
    const resend = resendClient();
    for (;;) {
      const current = await prisma.emailCampaign.findUnique({ where: { id: campaignId }, select: { status: true } });
      if (current?.status !== "sending") return;
      const usage = await getEmailUsage();
      if (usage.available <= 0) {
        const monthOut = usage.availableMonth <= 0;
        const when = new Date(monthOut ? usage.monthResetsAt : usage.dayResetsAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
        await prisma.emailCampaign.update({ where: { id: campaignId }, data: { note: `Limite ${monthOut ? "mensal" : "diário"} do plano atingido. Continua sozinha em ${when}.` } });
        return;
      }
      const size = Math.min(BATCH_SIZE, usage.available);
      const batch = await prisma.$queryRaw<{ id: string; email: string; name: string; contactId: string | null }[]>`
        UPDATE "EmailSend" SET status = 'sending', "updatedAt" = now()
        WHERE id IN (
          SELECT id FROM "EmailSend" WHERE "campaignId" = ${campaignId} AND status = 'queued'
          ORDER BY "createdAt", id LIMIT ${size} FOR UPDATE SKIP LOCKED
        )
        RETURNING id, email, name, "contactId"`;
      if (batch.length === 0) {
        const pending = await prisma.emailSend.count({ where: { campaignId, status: { in: ["queued", "sending"] } } });
        if (pending === 0) await prisma.emailCampaign.update({ where: { id: campaignId }, data: { status: "sent", finishedAt: new Date(), note: null } });
        return;
      }
      const cities = new Map<string, string>();
      const contactIds = batch.map((row) => row.contactId).filter((value): value is string => !!value);
      if (contactIds.length) (await prisma.contact.findMany({ where: { id: { in: contactIds } }, select: { id: true, city: true } })).forEach((row) => row.city && cities.set(row.id, row.city));
      const messages = batch.map((row) => buildMessage(campaign, html, { email: row.email, name: row.name, city: row.contactId ? cities.get(row.contactId) : "" }, [{ name: "campaign", value: campaignId.replace(/[^a-zA-Z0-9_-]/g, "") }, { name: "send", value: row.id.replace(/[^a-zA-Z0-9_-]/g, "") }]));
      const { data, error } = await resend.batch.send(messages, { idempotencyKey: `email-campaign/${campaignId}/${batch.map((row) => row.id).sort().join(",")}`.slice(0, 256) });
      if (error) {
        const resendError = error as ResendError;
        if (isQuotaError(resendError) || !resendError.statusCode || resendError.statusCode >= 500) {
          // Cota/limite de taxa/instabilidade: devolve para a fila e tenta na próxima rodada.
          await prisma.emailSend.updateMany({ where: { id: { in: batch.map((row) => row.id) } }, data: { status: "queued" } });
          await prisma.emailCampaign.update({ where: { id: campaignId }, data: { note: isQuotaError(resendError) ? "O Resend limitou os envios agora; a fila tenta de novo em instantes." : `Resend indisponível (${resendError.message ?? "erro"}); tentando de novo.` } });
          return;
        }
        // Erro de validação (remetente, domínio, conteúdo): pausa para a equipe corrigir.
        await prisma.emailSend.updateMany({ where: { id: { in: batch.map((row) => row.id) } }, data: { status: "queued" } });
        await prisma.emailCampaign.update({ where: { id: campaignId }, data: { status: "paused", note: `O Resend recusou o envio: ${resendError.message ?? "erro desconhecido"}` } });
        void reportError("email-marketing.batch", new Error(resendError.message ?? "Resend recusou o lote"), { campaignId, name: resendError.name }, "warning");
        return;
      }
      const ids = data?.data ?? [];
      const sentAt = new Date();
      await prisma.$transaction(batch.map((row, index) => prisma.emailSend.update({
        where: { id: row.id },
        data: ids[index]?.id ? { status: "sent", resendId: ids[index].id, sentAt } : { status: "failed", failureReason: "O Resend não confirmou este envio", sentAt },
      })));
      await prisma.emailCampaign.update({ where: { id: campaignId }, data: { lockedUntil: new Date(Date.now() + LOCK_MS), note: null } });
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
  } catch (error) {
    console.error("[email-marketing] campanha", campaignId, error);
    void reportError("email-marketing.queue", error, { campaignId });
    await prisma.emailSend.updateMany({ where: { campaignId, status: "sending", resendId: null }, data: { status: "queued" } }).catch(() => undefined);
  } finally {
    await prisma.emailCampaign.update({ where: { id: campaignId }, data: { lockedUntil: null } }).catch(() => undefined);
  }
}

// ---------------------------------------------------------------- métricas

export type CampaignStats = { total: number; queued: number; sent: number; delivered: number; opened: number; clicked: number; bounced: number; complained: number; failed: number; skipped: number };

export async function campaignStats(campaignIds: string[]): Promise<Map<string, CampaignStats>> {
  const empty = (): CampaignStats => ({ total: 0, queued: 0, sent: 0, delivered: 0, opened: 0, clicked: 0, bounced: 0, complained: 0, failed: 0, skipped: 0 });
  const result = new Map<string, CampaignStats>(campaignIds.map((id) => [id, empty()]));
  if (campaignIds.length === 0) return result;
  const rows = await prisma.emailSend.groupBy({ by: ["campaignId", "status"], where: { campaignId: { in: campaignIds } }, _count: { _all: true } });
  for (const row of rows) {
    const stats = result.get(row.campaignId) ?? empty();
    const count = row._count._all;
    stats.total += count;
    // Funil acumulado: quem clicou também abriu, foi entregue e enviado.
    switch (row.status) {
      case "queued": case "sending": stats.queued += count; break;
      case "clicked": stats.clicked += count; stats.opened += count; stats.delivered += count; stats.sent += count; break;
      case "opened": stats.opened += count; stats.delivered += count; stats.sent += count; break;
      case "delivered": stats.delivered += count; stats.sent += count; break;
      case "sent": stats.sent += count; break;
      case "bounced": stats.bounced += count; stats.sent += count; break;
      case "complained": stats.complained += count; stats.delivered += count; stats.sent += count; break;
      case "failed": stats.failed += count; break;
      case "skipped": stats.skipped += count; break;
    }
    result.set(row.campaignId, stats);
  }
  return result;
}

// ---------------------------------------------------------------- webhook do Resend

const RANK: Record<string, number> = { queued: 0, sending: 0, sent: 1, delivered: 2, opened: 3, clicked: 4 };

/** Evento do webhook (email.delivered/opened/clicked/bounced/complained) → status do envio. */
export async function applyResendEvent(type: string, emailId: string, at: Date, detail?: string) {
  const send = await prisma.emailSend.findUnique({ where: { resendId: emailId }, select: { id: true, status: true, email: true } });
  if (!send) return false;
  const terminal = send.status === "bounced" || send.status === "complained";
  const bump = (status: string) => !terminal && (RANK[status] ?? 0) > (RANK[send.status] ?? 0) ? { status } : {};
  switch (type) {
    case "email.delivered":
      await prisma.emailSend.update({ where: { id: send.id }, data: { deliveredAt: at, ...bump("delivered") } });
      break;
    case "email.opened":
      await prisma.emailSend.updateMany({ where: { id: send.id, openedAt: null }, data: { openedAt: at } });
      await prisma.emailSend.update({ where: { id: send.id }, data: bump("opened") });
      break;
    case "email.clicked":
      await prisma.emailSend.updateMany({ where: { id: send.id, clickedAt: null }, data: { clickedAt: at } });
      await prisma.emailSend.updateMany({ where: { id: send.id, openedAt: null }, data: { openedAt: at } });
      await prisma.emailSend.update({ where: { id: send.id }, data: bump("clicked") });
      break;
    case "email.bounced":
      await prisma.emailSend.update({ where: { id: send.id }, data: { status: "bounced", bouncedAt: at, failureReason: (detail ?? "E-mail voltou (bounce)").slice(0, 500) } });
      break;
    case "email.complained":
      await prisma.emailSend.update({ where: { id: send.id }, data: { status: "complained", failureReason: "Marcou como spam" } });
      await unsubscribeEmail(send.email);
      break;
    case "email.suppressed":
      await prisma.emailSend.update({ where: { id: send.id }, data: { status: "bounced", bouncedAt: at, failureReason: "Endereço bloqueado no Resend por já ter voltado antes" } });
      break;
    case "email.failed":
      await prisma.emailSend.update({ where: { id: send.id }, data: { status: "failed", failureReason: (detail ?? "Falha no envio").slice(0, 500) } });
      break;
    default:
      return false;
  }
  return true;
}

/** Rastreio do domínio no Resend (abertura e clique); null = ainda não consultado. */
export type EmailTracking = { open: boolean; click: boolean };
const syncScope = globalThis as typeof globalThis & { __emailStatusSyncAt?: number; __emailStatusSyncing?: boolean; __emailTracking?: EmailTracking | null };
export const emailTracking = () => syncScope.__emailTracking ?? null;

const STATUS_SYNC_MS = 10 * 60_000;
const STATUS_SYNC_DAYS = 14;
const STATUS_SYNC_PAGES = 60;
/** O Resend aceita poucas chamadas por segundo, e o envio usa a mesma cota. */
const STATUS_SYNC_PAUSE_MS = 700;

/**
 * Busca no Resend a situação dos e-mails das campanhas (entregue, voltou, aberto, clicado). Não depende do webhook e
 * recupera o que já foi enviado; com o webhook ligado, os dois convivem (o status nunca regride).
 */
export async function syncResendStatuses(now = Date.now()) {
  if (!process.env.RESEND_API_KEY || syncScope.__emailStatusSyncing || now - (syncScope.__emailStatusSyncAt ?? 0) < STATUS_SYNC_MS) return 0;
  syncScope.__emailStatusSyncing = true;
  syncScope.__emailStatusSyncAt = now;
  try {
    const resend = resendClient();
    const pause = () => new Promise((resolve) => setTimeout(resolve, STATUS_SYNC_PAUSE_MS));
    const pending = await prisma.emailSend.findMany({
      where: { resendId: { not: null }, status: { in: ["sent", "delivered", "opened"] }, sentAt: { gte: new Date(now - STATUS_SYNC_DAYS * 86_400_000) } },
      orderBy: { sentAt: "asc" },
      select: { resendId: true, status: true, sentAt: true },
    });
    if (!pending.length) return 0;

    const domain = senderAddress().address.split("@")[1];
    const domains = await resend.domains.list();
    const found = domains.data?.data.find((item) => domain === item.name || domain.endsWith(`.${item.name}`));
    if (found) {
      await pause();
      const detail = (await resend.domains.get(found.id)).data as { open_tracking?: boolean; click_tracking?: boolean } | null;
      if (detail) syncScope.__emailTracking = { open: !!detail.open_tracking, click: !!detail.click_tracking };
    }

    const known = new Map(pending.map((item) => [item.resendId as string, item.status]));
    const oldest = (pending[0].sentAt?.getTime() ?? now) - 3_600_000;
    let after: string | undefined;
    let changed = 0;
    for (let page = 0; page < STATUS_SYNC_PAGES && known.size; page += 1) {
      await pause();
      const { data, error } = await resend.emails.list(after ? { limit: 100, after } : { limit: 100 });
      if (error || !data) throw new Error(error?.message ?? "lista de e-mails indisponível");
      for (const item of data.data) {
        const current = known.get(item.id);
        if (!current) continue;
        known.delete(item.id);
        if (item.last_event === current) continue;
        if (await applyResendEvent(`email.${item.last_event}`, item.id, new Date())) changed += 1;
      }
      const last = data.data.at(-1);
      if (!last || !data.has_more || new Date(last.created_at).getTime() < oldest) break;
      after = last.id;
    }
    if (changed) console.log(`[email] situação atualizada pelo Resend em ${changed} envio(s)`);
    return changed;
  } finally {
    syncScope.__emailStatusSyncing = false;
  }
}

export function verifyResendWebhook(payload: string, headers: Headers) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) throw new EmailMarketingError("RESEND_WEBHOOK_SECRET não configurado.", 503);
  const resend = new Resend(process.env.RESEND_API_KEY || "re_webhook_only");
  return resend.webhooks.verify({
    payload,
    headers: { id: headers.get("svix-id") ?? "", timestamp: headers.get("svix-timestamp") ?? "", signature: headers.get("svix-signature") ?? "" },
    webhookSecret: secret,
  });
}
