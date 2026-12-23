/**
 * /atendentes sem banco: pipeline exclusivo do atendente (colunas no estilo /pipelines), comparativo da equipe
 * para o gestor e quais abas cada perfil/escopo enxerga. Testado em tests/attendants-board.test.ts.
 */
import { attendantKpis, isAttendanceEligible, type AttendanceAuditFact } from "@/lib/attendants/attribution";
import { goalProgress, type AttendantGoal, type GoalStatus, type ItemCategory, type PerformanceRecord, type RewardRule } from "@/lib/attendants/performance";

/* ------------------------------------------------------------------ */
/* Abas por perfil                                                     */
/* ------------------------------------------------------------------ */

export type DashboardSection = "resumo" | "pipeline" | "vendas" | "auditoria";
export const SECTION_LABELS: Record<DashboardSection, string> = {
  resumo: "Visão geral",
  pipeline: "Pipeline de atendimentos",
  vendas: "Vendas geradas",
  auditoria: "Auditoria",
};

/**
 * Atendente: só os próprios dados (resumo, pipeline, vendas). Gestor na visão geral: resumo da equipe, vendas e
 * auditoria (o pipeline é por pessoa). Gestor focado num atendente: tudo daquele atendente.
 */
export function dashboardSections(input: { manager: boolean; attendantId: string | null; canReview: boolean }): DashboardSection[] {
  if (!input.manager) return ["resumo", "pipeline", "vendas"];
  const audit: DashboardSection[] = input.canReview ? ["auditoria"] : [];
  return input.attendantId ? ["resumo", "pipeline", "vendas", ...audit] : ["resumo", "vendas", ...audit];
}

/* ------------------------------------------------------------------ */
/* Pipeline exclusivo do atendente                                     */
/* ------------------------------------------------------------------ */

export type PipelineStage = "started" | "forwarded" | "won" | "lost";
export const PIPELINE_STAGES: { id: PipelineStage; title: string; hint: string }[] = [
  { id: "started", title: "Atendimento iniciado", hint: "Conversa em andamento ou ainda em análise" },
  { id: "forwarded", title: "Qualificado · loja / orçamento", hint: "Cliente qualificado, encaminhado para a loja" },
  { id: "won", title: "Venda fechada (VMSet)", hint: "Pedido faturado no VMSet a partir do atendimento" },
  { id: "lost", title: "Sem fechamento / encerrado", hint: "Interação superficial ou reprovado pelo gestor" },
];

export type PipelineSource = Pick<PerformanceRecord, "aiStatus" | "aiQualified" | "manualDecision" | "targetStore" | "store" | "netAmount"> & {
  id: string;
  category: ItemCategory;
  customerName: string;
  attendantId: string | null;
  aiSummary: string | null;
  attendanceAt: string;
  reward: number | null;
};

export type PipelineCard = {
  id: string;
  customerName: string;
  summary: string | null;
  store: string | null;
  amount: number | null;
  reward: number | null;
  /** Venda ainda sem veredito (não conta na meta até validar). */
  pending: boolean;
  attendanceAt: string;
};

export function pipelineStage(item: Pick<PipelineSource, "category" | "aiStatus" | "aiQualified" | "manualDecision" | "targetStore">): PipelineStage {
  if (item.category === "confirmed" || item.category === "validating") return "won";
  if (item.category === "discarded") return "lost";
  return isAttendanceEligible(item) || item.targetStore ? "forwarded" : "started";
}

/**
 * Colunas do pipeline só com os atendimentos do atendente informado (nunca de outro). Cada coluna traz a soma em R$:
 * venda fechada = valor líquido; demais = nada (ainda não há venda).
 */
export function buildAttendantPipeline(items: PipelineSource[], attendantId: string) {
  const own = items.filter((item) => item.attendantId === attendantId);
  return PIPELINE_STAGES.map((stage) => {
    const cards: PipelineCard[] = own
      .filter((item) => pipelineStage(item) === stage.id)
      .sort((a, b) => b.attendanceAt.localeCompare(a.attendanceAt))
      .map((item) => ({
        id: item.id,
        customerName: item.customerName,
        summary: item.aiSummary,
        store: stage.id === "won" ? item.store : item.targetStore ?? item.store,
        amount: stage.id === "won" ? item.netAmount : null,
        reward: stage.id === "won" ? item.reward : null,
        pending: item.category === "validating",
        attendanceAt: item.attendanceAt,
      }));
    const total = Math.round(cards.reduce((sum, card) => sum + (card.amount ?? 0) * 100, 0)) / 100;
    const rewards = Math.round(cards.reduce((sum, card) => sum + (card.reward ?? 0) * 100, 0)) / 100;
    return { ...stage, cards, total, rewards };
  });
}

/* ------------------------------------------------------------------ */
/* Comparativo da equipe (gestor, visão geral)                         */
/* ------------------------------------------------------------------ */

export type TeamRow = {
  id: string;
  name: string;
  attendances: number;
  qualifiedAttendances: number;
  validSales: number;
  revenue: number;
  conversionRate: number | null;
  averageTicket: number | null;
  reward: number;
  /** Premiação por bloco (a cada R$ X no mês): o valor é sempre o do mês, não o do período filtrado. */
  rewardMonthly: boolean;
  goalPercent: number | null;
  goalStatus: GoalStatus;
  /** Precisa de acompanhamento: abaixo do ritmo da meta ou conversão bem abaixo da média da equipe. */
  attention: boolean;
};

type TeamRecord = PerformanceRecord & AttendanceAuditFact;

const fact = (row: TeamRecord): AttendanceAuditFact => ({
  conversationId: row.conversationId, saleKey: row.saleKey, aiStatus: row.aiStatus, aiQualified: row.aiQualified, manualDecision: row.manualDecision, netAmount: row.netAmount,
});

/** Uma linha por atendente da equipe (inclusive quem ainda não tem atendimento), ordenada por faturamento gerado. */
export function teamComparison(input: {
  members: { id: string; name: string }[];
  records: TeamRecord[];
  monthRecords: TeamRecord[];
  goals: Map<string, AttendantGoal>;
  fallback: RewardRule;
  today: string;
}): TeamRow[] {
  const group = (list: TeamRecord[]) => {
    const map = new Map<string, TeamRecord[]>();
    for (const row of list) if (row.attendantId) map.set(row.attendantId, [...(map.get(row.attendantId) ?? []), row]);
    return map;
  };
  const byPeriod = group(input.records);
  const byMonth = group(input.monthRecords);
  const rows = input.members.map((member) => {
    const list = byPeriod.get(member.id) ?? [];
    const goal = input.goals.get(member.id) ?? null;
    const rule = goal?.reward ?? input.fallback;
    const kpis = attendantKpis(list.map(fact), rule);
    const month = attendantKpis((byMonth.get(member.id) ?? []).map(fact), rule);
    const progress = goalProgress(goal, { validSales: month.validSales, revenue: month.revenue }, input.today, input.fallback);
    return {
      id: member.id,
      name: member.name,
      attendances: new Set(list.map((row) => row.conversationId)).size,
      qualifiedAttendances: kpis.qualifiedAttendances,
      validSales: kpis.validSales,
      revenue: kpis.revenue,
      conversionRate: kpis.conversionRate,
      averageTicket: kpis.averageTicket,
      reward: rule.mode === "block" ? month.commissionForecast : kpis.commissionForecast,
      rewardMonthly: rule.mode === "block",
      goalPercent: progress.percent,
      goalStatus: progress.status,
      attention: false,
    };
  });
  const rated = rows.filter((row) => row.conversionRate !== null && row.qualifiedAttendances >= 3);
  const average = rated.length ? rated.reduce((sum, row) => sum + row.conversionRate!, 0) / rated.length : null;
  for (const row of rows) {
    const lowConversion = average !== null && row.qualifiedAttendances >= 3 && (row.conversionRate ?? 0) < average * 0.5;
    row.attention = row.goalStatus === "behind" || lowConversion;
  }
  return rows.sort((a, b) => b.revenue - a.revenue || b.validSales - a.validSales || a.name.localeCompare(b.name, "pt-BR"));
}

/* ------------------------------------------------------------------ */
/* Textos do detalhe do atendimento                                    */
/* ------------------------------------------------------------------ */

/** "Pedido #12345 no VMSet · Loja 1 · VENDEDOR: LUIZ HUMBERTO SILVA" (nº do pedido; senão o da nota). */
export function orderHeadline(detail: { orderNumber: string | null; invoiceNumber: string | null; store: string | null; seller: string | null }) {
  const number = detail.orderNumber?.trim() || detail.invoiceNumber?.trim() || "";
  return `Pedido ${number ? `#${number} ` : ""}no VMSet · Loja ${detail.store ?? "—"} · VENDEDOR: ${detail.seller?.trim() || "não informado"}`;
}

/** Posição no ranking: "1º", "2º"... (empate no critério mantém a ordem, posições seguem sequenciais). */
export const rankLabel = (position: number) => `${position}º`;
