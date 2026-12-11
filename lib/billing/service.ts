import "server-only";
import { randomUUID } from "node:crypto";
import { buildConfiguredPipeline, CRITICAL_DAYS, defaultPipelineStages, regularizedFromDispatches, sanitizePipelineStages, type PipelineStageConfig } from "@/lib/billing/pipeline";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { addDays, brClock, brDay } from "@/lib/br-time";
import { storeNameForErpCode } from "@/lib/stores";
import { listTemplates, sendTemplate, type WhatsAppTemplate } from "@/lib/meta-whatsapp";
import { ownTemplates } from "@/lib/meta-sample-templates";
import {
  CALL_LABEL, DELIVERED_LIKE, MAX_CALLS, MAX_RANGE_DAYS, autoRunDue, brandLabel, brandMessage, parseAutoSettings, parseBrand, withinMaxDaysLate, parseCallNumber, checkBillingPhone, groupCustomers, nextBillingStatus, parseVariables, planCampaign, summarizePlan, templateParamCount, templateParams, variableValues,
  type AutoReguaSettings, type BillingBrand, type BillingFilters, type CallLookup, type CallNumber, type CallRecord, type CustomerGroup, type PlannedDispatch, type Receivable, type StageRule, type TemplateVariable,
} from "@/lib/billing/rules";

const API_URL = () => process.env.VMSET_STOCK_URL?.trim() || "http://host.docker.internal:9005";
const API_TOKEN = () => process.env.VMSET_STOCK_TOKEN?.trim() ?? "";
const CACHE_MS = 5 * 60_000;
const receivableCache = new Map<string, { at: number; items: Receivable[] }>();

export class BillingError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "BillingError";
  }
}

/** Títulos a receber em aberto no VMSet (somente leitura), com cache curto por período. */
export async function fetchReceivables(from: string, to: string, fresh = false): Promise<Receivable[]> {
  const key = `${from}|${to}`;
  const cached = receivableCache.get(key);
  if (!fresh && cached && Date.now() - cached.at < CACHE_MS) return cached.items;
  let response: Response;
  try {
    response = await fetch(`${API_URL()}/receivables?from=${from}&to=${to}`, { headers: { "x-api-key": API_TOKEN() }, signal: AbortSignal.timeout(90_000), cache: "no-store" });
  } catch {
    throw new BillingError("VMSet indisponível no momento. Tente de novo em instantes.", 503);
  }
  if (!response.ok) throw new BillingError(response.status === 404 ? "Consulta de títulos ainda não disponível no VMSet (serviço desatualizado)." : "VMSet indisponível no momento. Tente de novo em instantes.", 503);
  const body = (await response.json().catch(() => null)) as { items?: Receivable[] } | null;
  const items = Array.isArray(body?.items) ? body.items : [];
  receivableCache.set(key, { at: Date.now(), items });
  if (receivableCache.size > 20) receivableCache.delete(receivableCache.keys().next().value as string);
  return items;
}

/** Chamadas já registradas (trava + status do envio) dos títulos informados. */
export async function loadCalls(titleIds: string[]): Promise<CallLookup> {
  const map = new Map<string, CallRecord>();
  for (let index = 0; index < titleIds.length; index += 5000) {
    const chunk = titleIds.slice(index, index + 5000);
    if (!chunk.length) continue;
    const rows = await prisma.$queryRaw<{ titleId: string; callNumber: number; status: string; sentAt: Date | null }[]>`
      SELECT c."titleId", c."callNumber", d.status, d."sentAt"
      FROM billing_title_calls c JOIN billing_dispatches d ON d.id = c."dispatchId"
      WHERE c."titleId" = ANY(${chunk}::text[])`;
    for (const row of rows) map.set(`${row.titleId}:${row.callNumber}`, { status: row.status, sentAt: row.sentAt ? row.sentAt.toISOString() : null });
  }
  return (titleId, callNumber) => map.get(`${titleId}:${callNumber}`);
}

/** Celulares fora dos disparos: sem WhatsApp (erro da Meta) ou descadastrados (SAIR/PARAR). */
async function blockedPhones() {
  const contacts = await prisma.contact.findMany({ where: { OR: [{ invalidWhatsApp: true }, { marketingOptOut: true }] }, select: { phone: true, invalidWhatsApp: true, marketingOptOut: true } });
  const invalid = new Set<string>();
  const optOut = new Set<string>();
  for (const contact of contacts) {
    const check = checkBillingPhone(contact.phone);
    if (!check.ok) continue;
    if (contact.invalidWhatsApp) invalid.add(check.phone);
    if (contact.marketingOptOut) optOut.add(check.phone);
  }
  return { invalid, optOut };
}

export async function getCustomers(filters: BillingFilters, options: { fresh?: boolean } = {}) {
  const receivables = await fetchReceivables(filters.dueFrom, filters.dueTo, options.fresh);
  const calls = await loadCalls(receivables.map((item) => item.id));
  const groups = groupCustomers(receivables, filters, brDay(), calls);
  const stores = [...new Map(receivables.filter((item) => item.storeCode).map((item) => [item.storeCode.replace(/^0+(?=\d)/, ""), item.store])).entries()]
    .map(([code, name]) => ({ code, name })).sort((a, b) => Number(a.code) - Number(b.code));
  return { groups, stores };
}

// ---------------------------------------------------------------- pipeline da régua

/**
 * Pipeline de cobrança: etapas configuradas com quantidade de clientes e R$, sobre os mesmos filtros (loja,
 * vencimento, etapa) do resto do Financeiro.
 */
export async function billingPipeline(filters: BillingFilters) {
  const receivables = await fetchReceivables(filters.dueFrom, filters.dueTo);
  const calls = await loadCalls(receivables.map((item) => item.id));
  const groups = groupCustomers(receivables, filters, brDay(), calls);
  const stages = await getStages();
  const now = new Date();
  const ruleOf = (callNumber: CallNumber): StageRule => {
    const stage = stages.find((item) => item.callNumber === callNumber)!;
    return { callNumber, daysOverdue: stage.daysOverdue, minIntervalDays: stage.minIntervalDays };
  };
  const dispatches = await prisma.billingDispatch.findMany({
    where: { status: { in: [...DELIVERED_LIKE] }, oldestDue: { gte: filters.dueFrom, lte: filters.dueTo } },
    select: { cpf: true, customerName: true, storeCode: true, storeName: true, titleIds: true, amount: true, callNumber: true, status: true, sentAt: true },
    orderBy: { sentAt: "desc" },
    take: 3000,
  });
  const regularized = regularizedFromDispatches(
    dispatches.map((item) => ({ ...item, sentAt: item.sentAt?.toISOString() ?? null })),
    new Set(receivables.map((item) => item.id)),
    filters.stores ?? [],
  );
  const pipelineStages = await getPipelineStages();
  const rules = new Map(stages.map((stage) => [stage.callNumber, ruleOf(stage.callNumber)] as const));
  const { columns, unassigned } = buildConfiguredPipeline(groups, pipelineStages, rules, now, regularized);
  const stores = [...new Map(receivables.filter((item) => item.storeCode).map((item) => [item.storeCode.replace(/^0+(?=\d)/, ""), item.store])).entries()]
    .map(([code, name]) => ({ code, name })).sort((a, b) => Number(a.code) - Number(b.code));
  return { stages, columns, unassigned, criticalDays: CRITICAL_DAYS, stores };
}

// ---------------------------------------------------------------- régua

export type StageView = {
  callNumber: CallNumber; name: string; templateName: string | null; templateLanguage: string; daysOverdue: number; minIntervalDays: number; variables: TemplateVariable[]; isActive: boolean;
  /** Modelo da Zeis (o templateName acima é o da Óticas Brasil) e qual dos dois vai ao cliente. */
  zeisTemplateName: string | null; zeisTemplateLanguage: string; zeisVariables: TemplateVariable[]; brand: BillingBrand;
};

const NO_ZEIS = { zeisTemplateName: null, zeisTemplateLanguage: "pt_BR", zeisVariables: ["nome", "valor", "vencimento", "loja"] as TemplateVariable[], brand: "oticas" as const };
const DEFAULT_STAGES: StageView[] = [
  { callNumber: 1, name: "1ª Chamada", templateName: null, templateLanguage: "pt_BR", daysOverdue: 1, minIntervalDays: 0, variables: ["nome", "valor", "vencimento", "loja"], isActive: false, ...NO_ZEIS },
  { callNumber: 2, name: "2ª Chamada", templateName: null, templateLanguage: "pt_BR", daysOverdue: 15, minIntervalDays: 7, variables: ["nome", "valor", "vencimento", "loja"], isActive: false, ...NO_ZEIS },
];

/** 1ª e 2ª chamada sempre existem (padrão quando não salvas); etapas extras (3ª..) vêm do banco, em sequência. */
export async function getStages(): Promise<StageView[]> {
  const rows = await prisma.billingStage.findMany({ orderBy: { callNumber: "asc" } });
  const view = (row: (typeof rows)[number]): StageView => ({
    callNumber: row.callNumber, name: row.name, templateName: row.templateName, templateLanguage: row.templateLanguage, daysOverdue: row.daysOverdue, minIntervalDays: row.minIntervalDays, variables: parseVariables(row.variables), isActive: row.isActive,
    zeisTemplateName: row.zeisTemplateName, zeisTemplateLanguage: row.zeisTemplateLanguage, zeisVariables: parseVariables(row.zeisVariables), brand: parseBrand(row.brand) ?? "oticas",
  });
  const stages = DEFAULT_STAGES.map((fallback) => {
    const row = rows.find((item) => item.callNumber === fallback.callNumber);
    return row ? view(row) : fallback;
  });
  for (let number = DEFAULT_STAGES.length + 1; number <= MAX_CALLS; number += 1) {
    const row = rows.find((item) => item.callNumber === number);
    if (!row) break;
    stages.push(view(row));
  }
  return stages;
}

/** O que já existe ligado à chamada: envios na fila (bloqueiam a exclusão) e envios já feitos (histórico preservado). */
export async function stageImpact(input: unknown) {
  const callNumber = parseCallNumber(input);
  if (!callNumber) throw new BillingError("Chamada inválida.");
  const [pending, sent] = await Promise.all([
    prisma.billingDispatch.count({ where: { callNumber, status: { in: ["pending", "sending"] } } }),
    prisma.billingDispatch.count({ where: { callNumber, status: { in: [...DELIVERED_LIKE] } } }),
  ]);
  return { callNumber, pending, sent };
}

/**
 * Remove a última etapa extra (3ª em diante). As do meio não saem porque cada chamada depende da anterior e o
 * histórico de envios fica gravado pelo número da chamada. Com envio na fila, a exclusão é recusada.
 */
export async function deleteStage(input: unknown) {
  const callNumber = parseCallNumber(input);
  const stages = await getStages();
  if (!callNumber || callNumber <= DEFAULT_STAGES.length) throw new BillingError("A 1ª e a 2ª chamada não podem ser excluídas; desative-as.");
  if (stages[stages.length - 1]?.callNumber !== callNumber) throw new BillingError("Exclua primeiro a última etapa da régua.");
  const impact = await stageImpact(callNumber);
  if (impact.pending > 0) throw new BillingError(`Há ${impact.pending} envio(s) desta chamada na fila. Aguarde terminar ou cancele a campanha antes de excluir.`);
  await prisma.billingStage.delete({ where: { callNumber } });
  return getStages();
}

const clampInt = (value: unknown, min: number, max: number, fallback: number) => {
  const number = Math.round(Number(value));
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
};

export async function approvedTemplates(): Promise<WhatsAppTemplate[]> {
  const list = await listTemplates();
  return ownTemplates(list).filter((template) => template.status === "APPROVED");
}

/** Modelo precisa estar aprovado e as variáveis precisam cobrir {{1}}..{{n}} do corpo. */
async function checkTemplate(name: string, language: string, variables: TemplateVariable[]) {
  const template = (await approvedTemplates()).find((item) => item.name === name && item.language === language);
  if (!template) throw new BillingError("Escolha um modelo aprovado pela Meta.");
  const needed = templateParamCount(template.body);
  if (variables.length !== needed) throw new BillingError(`O modelo "${name}" pede ${needed} variável(is); configure ${needed}.`);
  if (template.headerFormat && template.headerFormat !== "TEXT") throw new BillingError("Use um modelo sem mídia no cabeçalho.");
  if (/\{\{\d+\}\}/.test(template.headerText ?? "")) throw new BillingError("Use um modelo sem variável no cabeçalho.");
  return template;
}

export async function saveStage(input: Record<string, unknown>, userId: string) {
  const callNumber = parseCallNumber(input.callNumber);
  if (!callNumber) throw new BillingError(`Chamada inválida (máximo de ${MAX_CALLS} etapas).`);
  // Etapas em sequência: a 4ª só existe depois da 3ª, e assim por diante.
  if (callNumber > DEFAULT_STAGES.length && !(await getStages()).some((stage) => stage.callNumber === callNumber - 1)) throw new BillingError("Crie as etapas anteriores antes desta.");
  const templateName = typeof input.templateName === "string" && input.templateName.trim() ? input.templateName.trim() : null;
  const templateLanguage = typeof input.templateLanguage === "string" && input.templateLanguage.trim() ? input.templateLanguage.trim() : "pt_BR";
  const variables = parseVariables(input.variables);
  const zeisTemplateName = typeof input.zeisTemplateName === "string" && input.zeisTemplateName.trim() ? input.zeisTemplateName.trim() : null;
  const zeisTemplateLanguage = typeof input.zeisTemplateLanguage === "string" && input.zeisTemplateLanguage.trim() ? input.zeisTemplateLanguage.trim() : "pt_BR";
  const zeisVariables = parseVariables(input.zeisVariables);
  const brand = parseBrand(input.brand) ?? "oticas";
  const isActive = input.isActive === true;
  const chosen = brand === "zeis" ? zeisTemplateName : templateName;
  if (isActive && !chosen) throw new BillingError(`Escolha o modelo ${brandLabel(brand)} antes de ativar a chamada (é ele que vai ao cliente).`);
  if (templateName) await checkTemplate(templateName, templateLanguage, variables);
  if (zeisTemplateName) await checkTemplate(zeisTemplateName, zeisTemplateLanguage, zeisVariables);
  const defaultName = CALL_LABEL[callNumber].replace(/^./, (letter) => letter.toUpperCase());
  const data = {
    name: typeof input.name === "string" && input.name.trim() ? input.name.trim().slice(0, 60) : defaultName,
    templateName, templateLanguage, variables, zeisTemplateName, zeisTemplateLanguage, zeisVariables, brand,
    // Negativo = dias ANTES do vencimento (lembrete); a 2ª chamada é sempre depois do vencimento.
    daysOverdue: clampInt(input.daysOverdue, callNumber === 1 ? -30 : 0, 365, callNumber === 1 ? 1 : 15 * (callNumber - 1)),
    minIntervalDays: callNumber > 1 ? clampInt(input.minIntervalDays, 0, 180, 7) : 0,
    isActive, updatedById: userId,
  };
  await prisma.billingStage.upsert({ where: { callNumber }, create: { id: `billing-stage-${callNumber}`, callNumber, ...data }, update: data });
  return getStages();
}

// ---------------------------------------------------------------- campanhas

export type CampaignInput = {
  name: string; callNumber: CallNumber; filters: BillingFilters; allowSkip: boolean; templateName?: string; templateLanguage?: string; variables?: TemplateVariable[];
  /** Modelo da marca (Óticas Brasil / Zeis) configurado na régua; sem modelo avulso, vale o da marca. */
  brand?: BillingBrand | null;
  /** Trava: cliente com algum título vencido há mais dias que isto fica de fora (régua automática). */
  maxCustomerDaysLate?: number | null;
  automatic?: boolean;
};

async function campaignSetup(input: CampaignInput, audienceOnly = false) {
  const stage = (await getStages()).find((item) => item.callNumber === input.callNumber);
  if (!stage) throw new BillingError(`A ${CALL_LABEL[input.callNumber] ?? "chamada"} não existe na Régua de Cobrança.`);
  // Sem modelo avulso, vale o modelo da marca pedida (ou a escolhida na régua para esta chamada).
  const message = brandMessage(stage, input.brand ?? stage.brand);
  const templateName = input.templateName || message.templateName;
  const templateLanguage = input.templateName ? input.templateLanguage || "pt_BR" : message.templateLanguage;
  const variables = input.variables?.length ? input.variables : message.variables;
  const brand: BillingBrand | null = input.templateName ? input.brand ?? null : message.brand;
  const rule: StageRule = { callNumber: input.callNumber, daysOverdue: stage.daysOverdue, minIntervalDays: stage.minIntervalDays };
  // Etapa "Público" do assistente: contagem e auditoria sem exigir o modelo (ele é escolhido na etapa seguinte).
  if (audienceOnly) return { template: null, templateName: templateName ?? "", templateLanguage, variables, rule, brand };
  if (!templateName) throw new BillingError(`Configure o modelo ${brandLabel(message.brand)} da ${CALL_LABEL[input.callNumber]} em Régua de Cobrança.`);
  const template = await checkTemplate(templateName, templateLanguage, variables);
  return { template, templateName, templateLanguage, variables, rule, brand };
}

/** Telefones que já receberam ou estão na fila para receber esta chamada (trava estrita por número). */
export async function loadCalledPhones(callNumber: number): Promise<Set<string>> {
  const set = new Set<string>();
  const calls = await prisma.billingPhoneCall.findMany({
    where: { callNumber },
    select: { phone: true },
  });
  for (const call of calls) {
    if (call.phone) set.add(call.phone);
  }
  const dispatches = await prisma.billingDispatch.findMany({
    where: {
      callNumber,
      status: { in: ["pending", "sending", "sent", "delivered", "read"] },
      phone: { not: null },
    },
    select: { phone: true },
  });
  for (const d of dispatches) {
    if (d.phone) set.add(d.phone);
  }
  return set;
}

async function buildPlan(input: CampaignInput, fresh = false, audienceOnly = false) {
  const setup = await campaignSetup(input, audienceOnly);
  const { groups: found } = await getCustomers(input.filters, { fresh });
  const groups = found.filter((group) => withinMaxDaysLate(group, input.maxCustomerDaysLate));
  const blocked = await blockedPhones();
  const alreadyCalledPhones = await loadCalledPhones(input.callNumber);
  const plan = planCampaign(groups, setup.rule, new Date(), {
    allowSkip: input.allowSkip,
    isFlagged: (phone) => blocked.invalid.has(phone),
    alreadyCalledPhones,
  }).map((item): PlannedDispatch => (item.status === "eligible" && item.phone && blocked.optOut.has(item.phone)
      ? { ...item, status: "ignored_invalid_phone", phone: null, reason: "Cliente descadastrado (SAIR)" }
      : item));
  const stores = await prisma.store.findMany({ select: { number: true, name: true } });
  const storeName = (group: CustomerGroup) => {
    const name = storeNameForErpCode(stores, group.storeCode);
    return name.startsWith("LJ ") || name === "Loja não informada" ? "Óticas Brasil" : name;
  };
  return { ...setup, plan, storeName };
}

export async function previewCampaign(input: CampaignInput, options: { audienceOnly?: boolean } = {}) {
  const { plan, template, variables, storeName, rule } = await buildPlan(input, false, options.audienceOnly === true);
  const sampleItem = plan.find((item) => item.status === "eligible");
  return {
    summary: summarizePlan(plan),
    rule,
    template: template ? { name: template.name, language: template.language, body: template.body } : null,
    sample: sampleItem ? { name: sampleItem.group.name, params: templateParams(variables, sampleItem, storeName(sampleItem.group)), values: variableValues(sampleItem, storeName(sampleItem.group)) } : null,
    rows: plan.slice(0, 200).map((item) => ({
      cpf: item.group.cpf, name: item.group.name, store: item.group.store, phone: item.phone, status: item.status, reason: item.reason,
      amount: item.status === "eligible" ? item.amount : item.group.amount, daysLate: item.daysLate, titles: item.titles.length || item.group.titles.length,
    })),
  };
}

/**
 * Cria a campanha: cada cliente vira uma linha; títulos aptos são travados em billing_title_calls com
 * ON CONFLICT DO NOTHING (só fica com o envio quem ganhou a trava). Inválidos/duplicados ficam no log sem ir à fila.
 */
export async function createCampaign(input: CampaignInput, user: { id: string; name?: string | null }) {
  // Etapa inativa na Régua não dispara: a prévia continua liberada, o envio não.
  const stage = (await getStages()).find((item) => item.callNumber === input.callNumber);
  if (stage && !stage.isActive) throw new BillingError(`A ${stage.name} está inativa na Régua de Cobrança. Ative a etapa para enviar.`);
  const { plan, templateName, templateLanguage, variables, storeName, brand } = await buildPlan(input, true);
  const summary = summarizePlan(plan);
  if (!summary.eligible) throw new BillingError("Nenhum cliente apto para envio com esses filtros.");
  const campaign = await prisma.billingCampaign.create({
    data: {
      id: randomUUID(), name: input.name.slice(0, 120), callNumber: input.callNumber, templateName, templateLanguage, variables,
      filters: input.filters as object, allowSkip: input.allowSkip, brand, automatic: input.automatic === true, status: "sending", startedAt: new Date(), createdById: user.id, createdByName: user.name ?? null,
    },
  });
  for (const item of plan) {
    const id = randomUUID();
    const base = {
      id, campaignId: campaign.id, callNumber: input.callNumber, cpf: item.group.cpf, customerName: item.group.name, rawPhone: item.group.mobile || item.group.phone || null,
      storeCode: item.group.storeCode || null, storeName: item.group.store || null, templateName,
    };
    if (item.status !== "eligible") {
      const titles = item.group.titles;
      await prisma.billingDispatch.create({
        data: { ...base, titleIds: titles.map((title) => title.id), titleRefs: refs(titles), amount: item.group.amount, oldestDue: item.group.oldestDue, daysLate: item.group.daysLate, status: item.status, reason: item.reason },
      });
      continue;
    }
    await prisma.$transaction(async (tx) => {
      await tx.billingDispatch.create({
        data: { ...base, phone: item.phone, titleIds: item.titles.map((title) => title.id), titleRefs: refs(item.titles), amount: item.amount, oldestDue: item.oldestDue, daysLate: item.daysLate, status: "pending", params: [] },
      });

      // Trava atômica no banco por telefone normalizado + chamada (garante unicidade sob concorrência e retries):
      const wonPhone = await tx.$queryRaw<{ phone: string }[]>`
        INSERT INTO billing_phone_calls (phone, "callNumber", "dispatchId", "campaignId")
        VALUES (${item.phone}, ${input.callNumber}, ${id}, ${campaign.id})
        ON CONFLICT (phone, "callNumber") DO NOTHING
        RETURNING phone`;

      if (!wonPhone.length) {
        await tx.billingDispatch.update({
          where: { id },
          data: {
            status: "ignored_duplicate",
            reason: "skipped_duplicate_phone_call: já recebeu esta chamada neste número",
          },
        });
        return;
      }

      const won = await tx.$queryRaw<{ titleId: string }[]>`
        INSERT INTO billing_title_calls ("titleId", "callNumber", "dispatchId", "campaignId")
        SELECT unnest(${item.titles.map((title) => title.id)}::text[]), ${input.callNumber}, ${id}, ${campaign.id}
        ON CONFLICT DO NOTHING RETURNING "titleId"`;
      const wonIds = new Set(won.map((row) => row.titleId));
      const kept = item.titles.filter((title) => wonIds.has(title.id));
      if (!kept.length) {
        await tx.$executeRaw`DELETE FROM billing_phone_calls WHERE "dispatchId" = ${id}`;
        await tx.billingDispatch.update({ where: { id }, data: { status: "ignored_duplicate", reason: `Já recebeu a ${CALL_LABEL[input.callNumber]} (outra campanha)` } });
        return;
      }
      const amount = Math.round(kept.reduce((sum, title) => sum + title.amount, 0) * 100) / 100;
      const narrowed = { ...item, titles: kept, amount, oldestDue: kept[0].due, daysLate: Math.max(...kept.map((title) => title.daysLate)) };
      await tx.billingDispatch.update({
        where: { id },
        data: { titleIds: kept.map((title) => title.id), titleRefs: refs(kept), amount, oldestDue: narrowed.oldestDue, daysLate: narrowed.daysLate, params: templateParams(variables, narrowed, storeName(item.group)) },
      });
    });
  }
  void runBillingQueue();
  return campaign;
}

const refs = (titles: { number: string; installment: string }[]) => titles.map((title) => `${title.number}${title.installment ? `/${title.installment}` : ""}`).join(", ").slice(0, 500);

export async function controlCampaign(id: string, action: "pause" | "resume" | "cancel") {
  const campaign = await prisma.billingCampaign.findUnique({ where: { id } });
  if (!campaign) throw new BillingError("Campanha não encontrada.", 404);
  if (campaign.status === "done" || campaign.status === "cancelled") throw new BillingError("Campanha já encerrada.");
  if (action === "pause") await prisma.billingCampaign.update({ where: { id }, data: { status: "paused", pauseReason: "Pausada pela equipe" } });
  if (action === "resume") {
    await prisma.billingCampaign.update({ where: { id }, data: { status: "sending", pauseReason: null } });
    void runBillingQueue();
  }
  if (action === "cancel") {
    const pending = await prisma.billingDispatch.findMany({ where: { campaignId: id, status: "pending" }, select: { id: true } });
    await prisma.billingDispatch.updateMany({ where: { id: { in: pending.map((row) => row.id) }, status: "pending" }, data: { status: "cancelled", reason: "Campanha cancelada" } });
    await releaseLocks(pending.map((row) => row.id));
    await prisma.billingCampaign.update({ where: { id }, data: { status: "cancelled", finishedAt: new Date() } });
  }
}

/** Libera as travas (título e telefone) de envios que comprovadamente não saíram, para poder tentar de novo. */
async function releaseLocks(dispatchIds: string[]) {
  if (!dispatchIds.length) return;
  await prisma.$executeRaw`DELETE FROM billing_title_calls WHERE "dispatchId" = ANY(${dispatchIds}::text[])`;
  await prisma.$executeRaw`DELETE FROM billing_phone_calls WHERE "dispatchId" = ANY(${dispatchIds}::text[])`;
}

export async function listCampaigns() {
  const campaigns = await prisma.billingCampaign.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
  const counts = await prisma.billingDispatch.groupBy({ by: ["campaignId", "status"], where: { campaignId: { in: campaigns.map((item) => item.id) } }, _count: { _all: true } });
  return campaigns.map((campaign) => ({
    ...campaign,
    counts: Object.fromEntries(counts.filter((row) => row.campaignId === campaign.id).map((row) => [row.status, row._count._all])) as Record<string, number>,
  }));
}

// ---------------------------------------------------------------- envio (fila no banco)

const SEND_DELAY_MS = 400;
const STUCK_MS = 10 * 60_000;
let running = false;

/**
 * Fila de envio: pega um pendente por vez com UPDATE condicional (pending → sending), então as duas cores do
 * blue/green nunca enviam o mesmo item. Antes de enviar confere de novo as travas de título e de telefone.
 */
export async function runBillingQueue() {
  if (running) return;
  running = true;
  try {
    // Envio que ficou "enviando" (queda no meio): não reenvia (pode ter saído); vira falha para conferência.
    await prisma.billingDispatch.updateMany({ where: { status: "sending", updatedAt: { lt: new Date(Date.now() - STUCK_MS) } }, data: { status: "failed", reason: "Envio interrompido sem confirmação da Meta", failedAt: new Date() } });
    for (;;) {
      const next = await prisma.billingDispatch.findFirst({ where: { status: "pending", campaign: { status: "sending" } }, orderBy: { createdAt: "asc" }, include: { campaign: true } });
      if (!next) break;
      const claimed = await prisma.billingDispatch.updateMany({ where: { id: next.id, status: "pending" }, data: { status: "sending" } });
      if (claimed.count !== 1) continue;

      const locks = await prisma.billingTitleCall.count({ where: { dispatchId: next.id } });
      const phoneLock = next.phone
        ? await prisma.billingPhoneCall.findFirst({ where: { dispatchId: next.id, phone: next.phone, callNumber: next.callNumber } })
        : null;

      if (!locks || !phoneLock || !next.phone) {
        await prisma.billingDispatch.update({
          where: { id: next.id },
          data: {
            status: !next.phone ? "ignored_invalid_phone" : "ignored_duplicate",
            reason: !next.phone ? "invalid_phone" : !phoneLock ? "skipped_duplicate_phone_call: já recebeu esta chamada neste número" : "Trava do título não encontrada",
          },
        });
        if (phoneLock) await releaseLocks([next.id]);
        continue;
      }

      // Verificação de segurança: algum outro envio com o mesmo telefone e chamada já foi concluído com sucesso?
      const priorSent = await prisma.billingDispatch.findFirst({
        where: {
          phone: next.phone,
          callNumber: next.callNumber,
          status: { in: ["sent", "delivered", "read"] },
          id: { not: next.id },
        },
        select: { id: true },
      });
      if (priorSent) {
        await prisma.billingDispatch.update({
          where: { id: next.id },
          data: {
            status: "ignored_duplicate",
            reason: "skipped_duplicate_phone_call: já recebeu esta chamada neste número",
          },
        });
        await releaseLocks([next.id]);
        continue;
      }

      try {
        const params = Array.isArray(next.params) ? next.params.map(String) : [];
        const result = await sendTemplate(next.phone, next.campaign.templateName, next.campaign.templateLanguage, params);
        await prisma.billingDispatch.update({ where: { id: next.id }, data: { status: "sent", sentAt: new Date(), externalId: result.messages?.[0]?.id ?? null } });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await prisma.billingDispatch.update({ where: { id: next.id }, data: { status: "failed", failedAt: new Date(), reason: message.slice(0, 500) } });
        await releaseLocks([next.id]);
        // Problema de conta/modelo/autenticação: pausa a campanha em vez de queimar a lista inteira.
        if (/\b(131031|132001|132000|190|131047|131056|80007|130429)\b/.test(message)) {
          await prisma.billingCampaign.update({ where: { id: next.campaignId }, data: { status: "paused", pauseReason: message.slice(0, 300) } });
        }
      }
      await new Promise((resolve) => setTimeout(resolve, SEND_DELAY_MS));
    }
    // Campanhas sem pendentes terminam.
    const open = await prisma.billingCampaign.findMany({ where: { status: "sending" }, select: { id: true } });
    for (const campaign of open) {
      const left = await prisma.billingDispatch.count({ where: { campaignId: campaign.id, status: { in: ["pending", "sending"] } } });
      if (!left) await prisma.billingCampaign.update({ where: { id: campaign.id }, data: { status: "done", finishedAt: new Date() } });
    }
  } catch (error) {
    console.error("[financeiro] fila de cobrança:", error);
  } finally {
    running = false;
  }
}

type StatusEvent = { id?: string; status?: string; timestamp?: string; errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[] };

/** Webhook da Meta: enviado → entregue → lido; falha libera a trava do título para nova tentativa. */
export async function applyBillingDispatchStatus(event: StatusEvent) {
  if (!event.id || !event.status) return;
  const row = await prisma.billingDispatch.findUnique({ where: { externalId: event.id }, select: { id: true, status: true } });
  if (!row) return;
  const next = nextBillingStatus(row.status, event.status);
  if (!next) return;
  const at = event.timestamp ? new Date(Number(event.timestamp) * 1000) : new Date();
  const error = event.errors?.[0];
  const updated = await prisma.billingDispatch.updateMany({
    where: { id: row.id, status: row.status },
    data: {
      status: next,
      ...(next === "delivered" ? { deliveredAt: at } : {}),
      ...(next === "read" ? { readAt: at } : {}),
      ...(next === "failed" ? { failedAt: at, reason: `${error?.code ? `${error.code}: ` : ""}${error?.error_data?.details ?? error?.title ?? error?.message ?? "Falha informada pela Meta"}`.slice(0, 500) } : {}),
    },
  });
  if (updated.count && next === "failed") await releaseLocks([row.id]);
}

// ---------------------------------------------------------------- etapas do pipeline

const PIPELINE_KEY = "billing.pipeline.stages";

/** Etapas do pipeline de cobrança salvas (CrmWorkspaceData); sem configuração válida, as 8 etapas padrão. */
export async function getPipelineStages(): Promise<PipelineStageConfig[]> {
  const row = await prisma.crmWorkspaceData.findUnique({ where: { key: PIPELINE_KEY }, select: { value: true } });
  const parsed = row ? sanitizePipelineStages((row.value as { stages?: unknown } | null)?.stages, MAX_CALLS) : null;
  return parsed?.ok ? parsed.stages : defaultPipelineStages(CRITICAL_DAYS);
}

/** Salva nome, ordem, gatilho e entrada automática das etapas (null = volta ao padrão). */
export async function savePipelineStages(input: unknown, userId: string) {
  if (input === null) {
    await prisma.crmWorkspaceData.deleteMany({ where: { key: PIPELINE_KEY } });
    return getPipelineStages();
  }
  const parsed = sanitizePipelineStages(input, MAX_CALLS);
  if (!parsed.ok) throw new BillingError(parsed.error);
  const value = { stages: parsed.stages, updatedById: userId, updatedAt: new Date().toISOString() } as unknown as Prisma.InputJsonValue;
  await prisma.crmWorkspaceData.upsert({ where: { key: PIPELINE_KEY }, create: { key: PIPELINE_KEY, value }, update: { value } });
  return parsed.stages;
}

// ---------------------------------------------------------------- régua automática

const AUTO_KEY = "billing.auto";
const AUTO_RUN_PREFIX = "billing.auto.run.";

export type AutoRunResult = { callNumber: number; stage: string; brand: string; campaignId?: string; queued?: number; skipped?: string };
export type AutoReguaView = AutoReguaSettings & { lastRun: { day: string; at: string; results: AutoRunResult[] } | null };

export async function getAutoRegua(): Promise<AutoReguaView> {
  const row = await prisma.crmWorkspaceData.findUnique({ where: { key: AUTO_KEY }, select: { value: true } });
  const value = (row?.value ?? {}) as Record<string, unknown>;
  const lastRun = value.lastRun && typeof value.lastRun === "object" ? (value.lastRun as AutoReguaView["lastRun"]) : null;
  return { ...parseAutoSettings(value), lastRun };
}

export async function saveAutoRegua(input: unknown, userId: string) {
  const settings = parseAutoSettings(input);
  if (settings.enabled) {
    const stages = await getStages();
    if (!stages.some((stage) => stage.isActive && brandMessage(stage).templateName)) throw new BillingError("Ative ao menos uma etapa com mensagem antes de ligar o envio automático.");
  }
  const current = await getAutoRegua();
  const value = { ...settings, lastRun: current.lastRun, updatedById: userId, updatedAt: new Date().toISOString() } as unknown as Prisma.InputJsonValue;
  await prisma.crmWorkspaceData.upsert({ where: { key: AUTO_KEY }, create: { key: AUTO_KEY, value }, update: { value } });
  return getAutoRegua();
}

let autoRunning = false;

/**
 * Disparo diário da régua: no horário configurado, cada etapa ativa vira uma campanha com o modelo da marca escolhida
 * (mesmas travas das campanhas manuais) e a trava de atraso máximo por cliente. Uma vez por dia: a chave do dia no
 * banco (INSERT sem duplicar) garante que as duas cores do blue/green não disparam juntas.
 */
export async function runAutoRegua(now: Date = new Date()) {
  if (autoRunning) return;
  autoRunning = true;
  try {
    const settings = await getAutoRegua();
    const clock = brClock(now);
    if (!autoRunDue(settings, clock, settings.lastRun?.day ?? null)) return;
    const claimed = await prisma.crmWorkspaceData.createMany({ data: [{ key: `${AUTO_RUN_PREFIX}${clock.day}`, value: { at: now.toISOString() } }], skipDuplicates: true });
    if (claimed.count !== 1) return;

    const today = clock.day;
    const label = `${today.slice(8, 10)}/${today.slice(5, 7)}`;
    // Vencimentos até 30 dias à frente (lembrete antes do vencimento) e o máximo para trás: a trava de atraso
    // precisa enxergar o título mais antigo do cliente para tirá-lo da régua inteiro.
    const back = MAX_RANGE_DAYS - 31;
    const filters: BillingFilters = { dueFrom: addDays(today, -back), dueTo: addDays(today, 30), stores: [], stage: "any", minDaysLate: null, maxDaysLate: null, minAmount: null, maxAmount: null, search: null };
    const results: AutoRunResult[] = [];
    for (const stage of await getStages()) {
      const message = brandMessage(stage);
      const base = { callNumber: stage.callNumber, stage: stage.name, brand: brandLabel(message.brand) };
      if (!stage.isActive) continue;
      if (!message.templateName) { results.push({ ...base, skipped: `Sem modelo ${brandLabel(message.brand)}` }); continue; }
      try {
        const campaign = await createCampaign(
          { name: `Régua automática · ${stage.name} · ${label}`, callNumber: stage.callNumber, filters, allowSkip: false, brand: message.brand, maxCustomerDaysLate: settings.maxDaysLate, automatic: true },
          { id: "regua-automatica", name: "Régua automática" },
        );
        const queued = await prisma.billingDispatch.count({ where: { campaignId: campaign.id, status: "pending" } });
        results.push({ ...base, campaignId: campaign.id, queued });
      } catch (error) {
        results.push({ ...base, skipped: error instanceof BillingError ? error.message : "Erro ao montar a campanha" });
        if (!(error instanceof BillingError)) console.error(`[financeiro] régua automática ${stage.name}:`, error);
      }
    }
    const fresh = await prisma.crmWorkspaceData.findUnique({ where: { key: AUTO_KEY }, select: { value: true } });
    const value = { ...((fresh?.value ?? {}) as object), lastRun: { day: today, at: now.toISOString(), results } } as unknown as Prisma.InputJsonValue;
    await prisma.crmWorkspaceData.update({ where: { key: AUTO_KEY }, data: { value } });
    console.log(`[financeiro] régua automática ${today}: ${results.map((item) => `${item.stage}=${item.queued ?? item.skipped}`).join(" · ") || "nenhuma etapa ativa"}`);
  } catch (error) {
    console.error("[financeiro] régua automática:", error);
  } finally {
    autoRunning = false;
  }
}
