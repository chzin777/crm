import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { addDays, brDay, brStartOfDay } from "@/lib/br-time";
import { AI_SETTINGS_KEY, callCostUsd, creditSummary, sanitizeAiSettings, type AiSettings } from "@/lib/ai/settings";
import { applyKnowledgeSources } from "@/lib/ai/knowledge-sources";

/** Mesmo nome de AI_AUTHOR (lib/ai/agent), repetido aqui para não importar o agente no painel. */
const AI_AUTHOR_NAME = "Assistente IA";

const STATUS_KEY = "ai-status";
const CACHE_MS = 30_000;
let cache: { at: number; value: AiSettings } | null = null;

/** Fontes automáticas (lojas, horários, pedidos, preços, crediário) valem pelo documento da Base de Conhecimento. */
async function withSources(value: AiSettings) {
  return applyKnowledgeSources(value).catch((error) => {
    console.error("[ai] fontes automáticas da base de conhecimento:", error);
    return value;
  });
}

export async function readAiSettings(): Promise<AiSettings> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const row = await prisma.crmWorkspaceData.findUnique({ where: { key: AI_SETTINGS_KEY }, select: { value: true } });
  const value = await withSources(sanitizeAiSettings(row?.value ?? {}));
  cache = { at: Date.now(), value };
  return value;
}

/** Documento de fonte automática ligado/desligado: vale na próxima resposta. */
export function invalidateAiSettingsCache() {
  cache = null;
}

export async function saveAiSettings(input: unknown) {
  const value = sanitizeAiSettings(input);
  const json = value as unknown as Prisma.InputJsonValue;
  await prisma.crmWorkspaceData.upsert({ where: { key: AI_SETTINGS_KEY }, create: { key: AI_SETTINGS_KEY, value: json }, update: { value: json } });
  const effective = await withSources(value);
  cache = { at: Date.now(), value: effective };
  return effective;
}

export type AiStatus = { lastOkAt: string | null; lastErrorAt: string | null; lastError: string | null; creditExhausted: boolean };

async function writeStatus(patch: Partial<AiStatus>) {
  const row = await prisma.crmWorkspaceData.findUnique({ where: { key: STATUS_KEY }, select: { value: true } });
  const value = { ...((row?.value ?? {}) as Partial<AiStatus>), ...patch } as Prisma.InputJsonValue;
  await prisma.crmWorkspaceData.upsert({ where: { key: STATUS_KEY }, create: { key: STATUS_KEY, value }, update: { value } });
}

export async function readAiStatus(): Promise<AiStatus> {
  const row = await prisma.crmWorkspaceData.findUnique({ where: { key: STATUS_KEY }, select: { value: true } });
  const value = (row?.value ?? {}) as Partial<AiStatus>;
  return { lastOkAt: value.lastOkAt ?? null, lastErrorAt: value.lastErrorAt ?? null, lastError: value.lastError ?? null, creditExhausted: value.creditExhausted === true };
}

/** O registro de consumo nunca derruba a resposta da IA. */
export async function recordAiUsage(entry: { feature: string; model: string; inputTokens: number; outputTokens: number; cachedTokens?: number; conversationId?: string | null; userId?: string | null; ok: boolean; error?: string; creditExhausted?: boolean; costUsd?: number }) {
  try {
    const settings = await readAiSettings();
    await prisma.aiUsage.create({
      data: {
        feature: entry.feature,
        model: entry.model,
        inputTokens: entry.inputTokens,
        outputTokens: entry.outputTokens,
        // Transcrição de áudio é cobrada por minuto: o custo já vem calculado.
        costUsd: entry.costUsd ?? callCostUsd(settings, entry),
        conversationId: entry.conversationId ?? null,
        userId: entry.userId ?? null,
        ok: entry.ok,
      },
    });
    const now = new Date().toISOString();
    await writeStatus(entry.ok ? { lastOkAt: now, creditExhausted: false } : { lastErrorAt: now, lastError: entry.error ?? null, creditExhausted: entry.creditExhausted === true });
  } catch (error) {
    console.error("[ai] registro de consumo:", error);
  }
}

export const AI_FEATURE_LABELS: Record<string, string> = {
  "operator-copilot": "Copiloto VMSet (atendente)",
  reply: "Sugerir resposta",
  summary: "Resumo do atendimento",
  products: "Sugestões de venda",
  agent: "Atendimento autônomo",
  playground: "Teste na página da IA",
  check: "Verificação de conexão",
  transcription: "Transcrição de áudio",
  knowledge_index: "Indexação da base de conhecimento",
  knowledge_search: "Busca na base de conhecimento",
  automation_builder: "Criação de automação com IA",
  "market-price": "Preço na internet (painel da loja)",
};

type Totals = { calls: number; inputTokens: number; outputTokens: number; costUsd: number };
type UsageRow = { bucket: string; calls: number; input: number; output: number; cost: number };

/** Painel de gastos: hoje, mês, 30 dias, por função e por dia (dias de Brasília), mais o saldo estimado. */
export async function aiUsageReport() {
  const settings = await readAiSettings();
  const today = brDay();
  const monthStart = `${today.slice(0, 8)}01`;
  const since30 = addDays(today, -29);
  const from30 = brStartOfDay(since30);
  const fromMonth = brStartOfDay(monthStart);
  const fromToday = brStartOfDay(today);
  const day = Prisma.sql`to_char("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD')`;

  const [daily, byFeature, monthTotals, todayTotals, allTotals, sinceCredit, status] = await Promise.all([
    prisma.$queryRaw<UsageRow[]>`SELECT ${day} AS bucket, COUNT(*)::int AS calls, COALESCE(SUM("inputTokens"),0)::int AS input, COALESCE(SUM("outputTokens"),0)::int AS output, COALESCE(SUM("costUsd"),0)::float8 AS cost FROM "AiUsage" WHERE "createdAt" >= ${from30} GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<UsageRow[]>`SELECT "feature" AS bucket, COUNT(*)::int AS calls, COALESCE(SUM("inputTokens"),0)::int AS input, COALESCE(SUM("outputTokens"),0)::int AS output, COALESCE(SUM("costUsd"),0)::float8 AS cost FROM "AiUsage" WHERE "createdAt" >= ${fromMonth} GROUP BY 1 ORDER BY cost DESC`,
    prisma.aiUsage.aggregate({ where: { createdAt: { gte: fromMonth } }, _count: true, _sum: { inputTokens: true, outputTokens: true, costUsd: true } }),
    prisma.aiUsage.aggregate({ where: { createdAt: { gte: fromToday } }, _count: true, _sum: { inputTokens: true, outputTokens: true, costUsd: true } }),
    prisma.aiUsage.aggregate({ _count: true, _sum: { inputTokens: true, outputTokens: true, costUsd: true } }),
    settings.creditLoadedAt ? prisma.aiUsage.aggregate({ where: { createdAt: { gte: settings.creditLoadedAt.length === 10 ? brStartOfDay(settings.creditLoadedAt) : new Date(settings.creditLoadedAt) } }, _sum: { costUsd: true } }) : null,
    readAiStatus(),
  ]);
  // Atuação no mês: conversas atendidas pela IA e mensagens que ela mandou ao cliente.
  const [agentConversations, aiMessages] = await Promise.all([
    prisma.aiUsage.findMany({ where: { feature: "agent", ok: true, createdAt: { gte: fromMonth }, conversationId: { not: null } }, distinct: ["conversationId"], select: { conversationId: true } }).then((rows) => rows.length),
    prisma.chatMessage.count({ where: { author: "bot", authorName: AI_AUTHOR_NAME, createdAt: { gte: fromMonth } } }),
  ]);

  const totals = (agg: { _count: number; _sum: { inputTokens: number | null; outputTokens: number | null; costUsd: Prisma.Decimal | null } }): Totals => ({
    calls: agg._count,
    inputTokens: agg._sum.inputTokens ?? 0,
    outputTokens: agg._sum.outputTokens ?? 0,
    costUsd: Number(agg._sum.costUsd ?? 0),
  });
  // 4 casas: uma chamada custa frações de centavo e não pode aparecer como zero.
  const toBrl = (usd: number) => (Number.isFinite(usd) ? Math.round(usd * settings.usdToBrl * 10_000) / 10_000 : 0);
  const withBrl = (value: Totals) => ({ ...value, costBrl: toBrl(value.costUsd) });

  const all = totals(allTotals);
  const month = totals(monthTotals);
  // Sem data da recarga, desconta todo o gasto registrado (nunca mostra saldo maior que o real).
  const spentSinceCredit = sinceCredit ? Number(sinceCredit._sum.costUsd ?? 0) : all.costUsd;
  const creditRemainingUsd = settings.creditLoadedUsd > 0 ? Math.max(0, settings.creditLoadedUsd - spentSinceCredit) : null;
  const agentMonthUsd = byFeature.find((row) => row.bucket === "agent")?.cost ?? 0;

  return {
    configured: !!process.env.OPENAI_API_KEY?.trim(),
    model: settings.model,
    usdToBrl: settings.usdToBrl,
    today: withBrl(totals(todayTotals)),
    month: withBrl(month),
    allTime: withBrl(all),
    monthlyBudgetBrl: settings.monthlyBudgetBrl,
    balance: creditSummary({ creditLoadedUsd: settings.creditLoadedUsd, spentSinceCreditUsd: spentSinceCredit, monthlyBudgetBrl: settings.monthlyBudgetBrl, monthSpentUsd: month.costUsd, usdToBrl: settings.usdToBrl }),
    activity: {
      conversations: agentConversations,
      messages: aiMessages,
      avgCostPerConversationBrl: agentConversations > 0 ? toBrl(agentMonthUsd / agentConversations) : 0,
    },
    credit: {
      loadedUsd: settings.creditLoadedUsd,
      loadedAt: settings.creditLoadedAt || null,
      spentUsd: spentSinceCredit,
      remainingUsd: creditRemainingUsd,
      // A conta zerou, mas a OpenAI segue respondendo: houve recarga não informada, o saldo mostrado não vale.
      outdated: creditRemainingUsd === 0 && !status.creditExhausted && !!status.lastOkAt,
      remainingBrl: creditRemainingUsd === null ? null : toBrl(creditRemainingUsd),
    },
    status,
    byFeature: byFeature.map((row) => ({ feature: row.bucket, label: AI_FEATURE_LABELS[row.bucket] ?? row.bucket, calls: row.calls, inputTokens: row.input, outputTokens: row.output, costBrl: toBrl(row.cost) })),
    daily: daily.map((row) => ({ day: row.bucket, calls: row.calls, tokens: row.input + row.output, costBrl: toBrl(row.cost) })),
  };
}

export type AiUsageReport = Awaited<ReturnType<typeof aiUsageReport>>;
