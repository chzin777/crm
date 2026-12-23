import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { brClock } from "@/lib/br-time";
import { createTemplate, listTemplates, sendTemplate } from "@/lib/meta-whatsapp";
import { publicBaseUrl } from "@/lib/tracked-links";
import { addDays, daysBetween, shiftMonths, todayBR, type Periods } from "@/lib/inteligencia/periods";
import { query } from "@/lib/inteligencia/db";
import { revenueReport } from "@/lib/inteligencia/reports/revenue";
import { overviewReport } from "@/lib/inteligencia/reports/overview";
import { operatingStoreRefs } from "@/lib/inteligencia/reports/common";
import { runSync } from "@/lib/inteligencia/sync";

/**
 * Resumo diário da rede no WhatsApp (modelo aprovado pela Meta: a mensagem sai fora da janela de 24 h).
 * Configuração em CrmWorkspaceData; a trava por dia no banco garante um envio só, mesmo com as duas cores do blue/green.
 */
export const SUMMARY_TEMPLATE = "resumo_inteligencia_diario";
const LANGUAGE = "pt_BR";
const SETTINGS_KEY = "inteligencia:resumo-diario";
const RUN_PREFIX = "inteligencia:resumo-diario:";

export type SummarySettings = {
  enabled: boolean;
  hour: number;
  phones: string[];
  lastRun?: { day: string; at: string; sent: number; failed: { phone: string; error: string }[] } | null;
};

const DEFAULTS: SummarySettings = { enabled: false, hour: 8, phones: [], lastRun: null };

export async function getSummarySettings(): Promise<SummarySettings> {
  const row = await prisma.crmWorkspaceData.findUnique({ where: { key: SETTINGS_KEY }, select: { value: true } });
  return { ...DEFAULTS, ...((row?.value ?? {}) as Partial<SummarySettings>) };
}

export async function saveSummarySettings(input: { enabled: boolean; hour: number; phones: string[] }) {
  const current = await getSummarySettings();
  const value = { ...current, ...input } as unknown as Prisma.InputJsonValue;
  await prisma.crmWorkspaceData.upsert({ where: { key: SETTINGS_KEY }, create: { key: SETTINGS_KEY, value }, update: { value } });
  return getSummarySettings();
}

/* ------------------------------------------------------------------ */
/* Conteúdo                                                            */
/* ------------------------------------------------------------------ */

const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const weekday = (day: string) => WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()];
const ddmm = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

function brl(n: number) {
  const abs = Math.abs(n);
  const sign = n < 0 ? "−" : "";
  if (abs >= 1_000_000) return `${sign}R$ ${(abs / 1_000_000).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`;
  if (abs >= 10_000) return `${sign}R$ ${(abs / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
  return `${sign}${abs.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })}`;
}
const pctText = (a: number, b: number) => {
  if (b <= 0) return "sem comparação";
  const r = (a - b) / b;
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
};

const periods = (from: string, to: string, cmpFrom: string, cmpTo: string): Periods => ({ from, to, cmpFrom, cmpTo, comparison: "anterior", days: daysBetween(from, to), cmpDays: daysBetween(cmpFrom, cmpTo) });

export type SummaryContent = { day: string; params: string[]; text: string };

/** Números de ontem, do mês até ontem, melhor loja, maior queda e estoque parado (6 variáveis do modelo). */
export async function buildSummary(today = todayBR()): Promise<SummaryContent> {
  const day = addDays(today, -1);
  const weekBefore = addDays(day, -7);
  const monthStart = `${day.slice(0, 8)}01`;
  const prevMonthStart = shiftMonths(monthStart, -1);
  const prevMonthTo = shiftMonths(day, -1);
  const [operating, daily, month, stock] = await Promise.all([
    operatingStoreRefs(),
    revenueReport(periods(day, day, weekBefore, weekBefore)),
    revenueReport(periods(monthStart, day, prevMonthStart, prevMonthTo)),
    overviewReport(periods(addDays(day, -29), day, addDays(day, -59), addDays(day, -30))),
  ]);

  const dayTotal = daily.total;
  const monthTotal = month.total;
  const elapsed = daysBetween(monthStart, day);
  const monthDays = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate();
  const projection = elapsed > 0 ? (monthTotal / elapsed) * monthDays : monthTotal;
  const best = [...daily.stores].sort((a, b) => b.revenue - a.revenue)[0];
  // Loja encerrada cai 100% por definição: não é o alerta do dia.
  const worst = month.stores.filter((s) => s.diff < 0 && operating.has(s.code)).sort((a, b) => a.diff - b.diff)[0];
  const name = (s: { label: string; sub: string }) => `${s.label}${s.sub ? ` ${s.sub}` : ""}`;
  const prevMonthName = MONTHS[Number(prevMonthStart.slice(5, 7)) - 1];

  const params = [
    `${weekday(day)}, ${ddmm(day)}`,
    `${brl(dayTotal)} (${pctText(dayTotal, daily.totalCmp)} vs ${weekday(weekBefore)} anterior)`,
    `${brl(monthTotal)} (${pctText(monthTotal, month.totalCmp)} vs mesmo período de ${prevMonthName}), projeção de ${brl(projection)}`,
    best ? `${name(best)} com ${brl(best.revenue)}` : "nenhuma venda registrada",
    worst ? `${name(worst)}, ${brl(worst.diff)} (${pctText(worst.revenue, worst.revenueCmp)})` : "nenhuma loja em queda",
    `${brl(stock.stock.idleValue)} em ${stock.stock.idlePieces.toLocaleString("pt-BR")} peças sem venda na própria loja em 30 dias`,
  ].map((p) => p.replace(/\s+/g, " ").trim());

  return { day, params, text: renderBody(params) };
}

const BODY = [
  "Resumo da rede Óticas Brasil de {{1}}.",
  "",
  "Faturamento do dia: {{2}}.",
  "Mês até agora: {{3}}.",
  "Melhor loja do dia: {{4}}.",
  "Maior queda no mês: {{5}}.",
  "Estoque parado: {{6}}.",
  "",
  "O raio X completo está no CRM, menu Inteligência.",
].join("\n");

const renderBody = (params: string[]) => BODY.replace(/\{\{(\d)\}\}/g, (_, n: string) => params[Number(n) - 1] ?? "");

/* ------------------------------------------------------------------ */
/* Modelo na Meta                                                      */
/* ------------------------------------------------------------------ */

export async function templateStatus(): Promise<{ status: string | null; rejectedReason?: string }> {
  const found = (await listTemplates()).find((t) => t.name === SUMMARY_TEMPLATE && t.language === LANGUAGE);
  return found ? { status: found.status, rejectedReason: found.rejectedReason } : { status: null };
}

export async function createSummaryTemplate() {
  return createTemplate({
    name: SUMMARY_TEMPLATE,
    language: LANGUAGE,
    category: "UTILITY",
    body: BODY,
    examples: [
      "quarta, 10/12",
      "R$ 182,4 mil (+8% vs quarta anterior)",
      "R$ 3,21 mi (−4% vs mesmo período de novembro), projeção de R$ 4,10 mi",
      "LJ 04 Centro com R$ 18,2 mil",
      "LJ 12 Shopping, −R$ 41,3 mil (−12%)",
      "R$ 1,66 mi em 4.530 peças sem venda na própria loja em 30 dias",
    ],
    footer: "Inteligência comercial · Óticas Brasil",
    buttons: [{ type: "URL", text: "Abrir o painel", url: `${publicBaseUrl()}/inteligencia` }],
  });
}

/* ------------------------------------------------------------------ */
/* Envio                                                               */
/* ------------------------------------------------------------------ */

export async function sendSummary(phones: string[], content?: SummaryContent) {
  const summary = content ?? (await buildSummary());
  let sent = 0;
  const failed: { phone: string; error: string }[] = [];
  for (const phone of phones) {
    try {
      await sendTemplate(phone, SUMMARY_TEMPLATE, LANGUAGE, summary.params);
      sent++;
    } catch (error) {
      failed.push({ phone, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { sent, failed, summary };
}

async function daySynced(day: string) {
  const rows = await query<{ ok: boolean }>("SELECT EXISTS (SELECT 1 FROM inteligencia.sync_dia WHERE dia = $1) ok", [day]);
  return rows[0]?.ok === true;
}

let running = false;

/** Chamado a cada minuto: no horário configurado, com as vendas de ontem já no espelho, envia uma vez por dia. */
export async function runDailySummary(now = new Date()) {
  if (running) return;
  running = true;
  try {
    const settings = await getSummarySettings();
    const clock = brClock(now);
    if (!settings.enabled || settings.phones.length === 0 || clock.hour < settings.hour || settings.lastRun?.day === clock.day) return;
    const yesterday = addDays(clock.day, -1);
    if (!(await daySynced(yesterday))) {
      await runSync({ maxPages: 2 });
      if (!(await daySynced(yesterday))) return;
    }
    const claimed = await prisma.crmWorkspaceData.createMany({ data: [{ key: `${RUN_PREFIX}${clock.day}`, value: { at: now.toISOString() } }], skipDuplicates: true });
    if (claimed.count !== 1) return;
    const result = await sendSummary(settings.phones, await buildSummary(clock.day));
    const fresh = await getSummarySettings();
    const value = { ...fresh, lastRun: { day: clock.day, at: now.toISOString(), sent: result.sent, failed: result.failed } } as unknown as Prisma.InputJsonValue;
    await prisma.crmWorkspaceData.update({ where: { key: SETTINGS_KEY }, data: { value } });
    console.log(`[inteligencia] resumo diário ${clock.day}: ${result.sent} enviado(s), ${result.failed.length} falha(s)`);
  } catch (error) {
    console.error("[inteligencia] resumo diário:", error);
  } finally {
    running = false;
  }
}
