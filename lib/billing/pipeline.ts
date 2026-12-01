/**
 * Régua + Pipeline de Cobrança (/financeiro/regua), sem banco: etapas da régua na linha do tempo, estágio de cada
 * cliente no ciclo de cobrança, contagens e valores (R$) por estágio e títulos regularizados depois da chamada.
 * Testado em tests/billing-pipeline.test.ts.
 */
import {
  DELIVERED_LIKE, MAX_CALLS, pickBillingPhone, planCampaign, summarizePlan, titleEligibility,
  type CallNumber, type CustomerGroup, type PlanSummary, type StageRule,
} from "@/lib/billing/rules";

/* ------------------------------------------------------------------ */
/* Linha do tempo da régua                                             */
/* ------------------------------------------------------------------ */

export type TimelineStage = { callNumber: CallNumber; name: string; daysOverdue: number; minIntervalDays: number; isActive: boolean };

/** Gatilho legível: "3 dias antes do vencimento", "No dia do vencimento", "15 dias após o vencimento". */
export function triggerLabel(daysOverdue: number) {
  if (daysOverdue === 0) return "No dia do vencimento";
  const days = Math.abs(daysOverdue);
  return `${days} dia${days === 1 ? "" : "s"} ${daysOverdue < 0 ? "antes do" : "após o"} vencimento`;
}

/**
 * Marcos da linha do tempo em ordem: o vencimento (dia 0) e cada chamada no seu gatilho. A 2ª chamada também
 * respeita o intervalo depois da 1ª, então o dia efetivo mais cedo é o maior entre o gatilho e (1ª + intervalo).
 */
export function buildTimeline<T extends TimelineStage>(stages: T[]) {
  // Cada chamada depois da 1ª também espera o intervalo após a anterior: o dia efetivo acumula em sequência.
  const effective = new Map<number, number>();
  for (const stage of [...stages].sort((a, b) => a.callNumber - b.callNumber)) {
    const previous = effective.get(stage.callNumber - 1);
    effective.set(stage.callNumber, stage.callNumber > 1 && previous !== undefined ? Math.max(stage.daysOverdue, previous + stage.minIntervalDays) : stage.daysOverdue);
  }
  const marks = [
    { kind: "due" as const, day: 0, label: "Vencimento" },
    ...stages.map((stage) => ({ kind: "call" as const, day: effective.get(stage.callNumber) ?? stage.daysOverdue, label: stage.name, stage })),
  ];
  // Vencimento antes da chamada do mesmo dia; chamadas pela ordem (1ª antes da 2ª) no empate.
  return marks.sort((a, b) => a.day - b.day || (a.kind === "due" ? -1 : b.kind === "due" ? 1 : (a.stage!.callNumber - b.stage!.callNumber)));
}

/** Problemas de configuração que atropelariam a régua (mostrados na tela antes de salvar). */
export function timelineWarnings(stages: TimelineStage[]) {
  const warnings: string[] = [];
  const ordered = [...stages].sort((a, b) => a.callNumber - b.callNumber);
  for (const stage of ordered) {
    if (stage.callNumber < 2) continue;
    const previous = ordered.find((item) => item.callNumber === stage.callNumber - 1);
    const n = stage.callNumber;
    if (previous && stage.daysOverdue <= previous.daysOverdue) warnings.push(`A ${n}ª chamada dispara no mesmo dia ou antes da ${n - 1}ª: aumente o gatilho da ${n}ª.`);
    if (stage.minIntervalDays < 1) warnings.push(`Sem intervalo mínimo, a ${n}ª chamada pode sair logo depois da ${n - 1}ª.`);
  }
  return warnings;
}

/* ------------------------------------------------------------------ */
/* Pipeline de cobrança                                                */
/* ------------------------------------------------------------------ */

export type PipelineStageId = "pre_due" | "waiting1" | "call1" | "waiting2" | "call2" | "call2_sent" | "critical" | "paid";
export const PIPELINE_STAGES: { id: PipelineStageId; title: string; hint: string }[] = [
  { id: "pre_due", title: "A Vencer / Dia 0", hint: "Ainda não venceram ou vencem hoje" },
  { id: "waiting1", title: "Aguardando gatilho da 1ª", hint: "Em atraso, antes do mínimo configurado" },
  { id: "call1", title: "Aptos 1ª Chamada", hint: "Atraso atingiu o gatilho; ainda sem registro da 1ª" },
  { id: "waiting2", title: "1ª Enviada / Em Intervalo", hint: "1ª registrada; aguardando confirmação ou intervalo" },
  { id: "call2", title: "Aptos 2ª Chamada", hint: "1ª entregue e intervalo mínimo cumprido" },
  { id: "call2_sent", title: "2ª Chamada Enviada", hint: "2ª chamada (ou etapa seguinte) já registrada" },
  { id: "critical", title: "Atraso crítico", hint: "Maior atraso: cobrança prioritária" },
  { id: "paid", title: "Regularizado", hint: "Títulos cobrados que saíram do aberto (pagos/baixados)" },
];
export const CRITICAL_DAYS = 60;

export type PipelineRules = { call1: StageRule; call2: StageRule; criticalDays?: number };

/**
 * Estágio do cliente no ciclo: atraso crítico tem prioridade; depois a chamada mais avançada que ele recebeu ou
 * pode receber agora (2ª apta → "2ª Chamada"; recebeu a 1ª e espera o intervalo → "Aguardando 2ª").
 */
export function customerStage(group: CustomerGroup, rules: PipelineRules, now: Date): Exclude<PipelineStageId, "paid"> {
  if (group.daysLate >= (rules.criticalDays ?? CRITICAL_DAYS)) return "critical";
  if (group.titles.some((title) => Object.keys(title.calls).some((key) => Number(key) >= 2 && title.calls[Number(key)]))) return "call2_sent";
  const hadFirst = group.titles.some((title) => title.calls[1] && DELIVERED_LIKE.has(title.calls[1].status));
  if (hadFirst) return group.titles.some((title) => titleEligibility(title, rules.call2, now) === true) ? "call2" : "waiting2";
  if (group.titles.some((title) => title.calls[1])) return "waiting2";
  if (group.titles.some((title) => titleEligibility(title, rules.call1, now) === true)) return "call1";
  return group.daysLate > 0 ? "waiting1" : "pre_due";
}

export type PipelineCard = {
  cpf: string;
  name: string;
  store: string;
  amount: number;
  titles: number;
  daysLate: number;
  oldestDue: string | null;
  phoneValid: boolean;
  /** Última chamada do cliente: "1ª enviada", "2ª entregue"... ou null. */
  callStatus: string | null;
};

export type Regularized = { cpf: string; name: string; store: string; amount: number; titles: number; callNumber: number; sentAt: string | null };

const round2 = (value: number) => Math.round(value * 100) / 100;
const STATUS_WORD: Record<string, string> = { pending: "na fila", sending: "enviando", sent: "enviada", delivered: "entregue", read: "lida", failed: "falhou", cancelled: "cancelada" };

function lastCall(group: CustomerGroup) {
  for (let number = MAX_CALLS; number >= 1; number -= 1) {
    const call = group.titles.map((title) => title.calls[number]).find(Boolean);
    if (call) return `${number}ª ${STATUS_WORD[call.status] ?? call.status}`;
  }
  return null;
}

/** Colunas com quantidade de clientes/títulos, soma em aberto (R$) e os cards (maiores valores primeiro, até `limit`). */
export function buildBillingPipeline(groups: CustomerGroup[], rules: PipelineRules, now: Date, regularized: Regularized[] = [], limit = 30) {
  const buckets = new Map<PipelineStageId, CustomerGroup[]>(PIPELINE_STAGES.map((stage) => [stage.id, []]));
  for (const group of groups) buckets.get(customerStage(group, rules, now))!.push(group);
  return PIPELINE_STAGES.map((stage) => {
    if (stage.id === "paid") {
      const cards = [...regularized].sort((a, b) => b.amount - a.amount);
      return {
        ...stage, customers: cards.length, titles: cards.reduce((sum, item) => sum + item.titles, 0), amount: round2(cards.reduce((sum, item) => sum + item.amount, 0)),
        cards: cards.slice(0, limit).map((item): PipelineCard => ({ cpf: item.cpf, name: item.name, store: item.store, amount: item.amount, titles: item.titles, daysLate: 0, oldestDue: null, phoneValid: true, callStatus: `${item.callNumber}ª chamada · regularizado` })),
      };
    }
    const list = [...buckets.get(stage.id)!].sort((a, b) => b.amount - a.amount);
    return {
      ...stage,
      customers: list.length,
      titles: list.reduce((sum, group) => sum + group.titles.length, 0),
      amount: round2(list.reduce((sum, group) => sum + group.amount, 0)),
      cards: list.slice(0, limit).map((group): PipelineCard => ({
        cpf: group.cpf, name: group.name, store: group.store, amount: group.amount, titles: group.titles.length, daysLate: group.daysLate, oldestDue: group.oldestDue,
        phoneValid: pickBillingPhone(group.mobile, group.phone).ok, callStatus: lastCall(group),
      })),
    };
  });
}

export type DispatchRecord = { cpf: string; customerName: string; storeCode: string | null; storeName: string | null; titleIds: string[]; amount: number; callNumber: number; status: string; sentAt: string | null };

/**
 * Cobrados que regularizaram: envio que saiu (enviada/entregue/lida) e cujos títulos não estão mais em aberto no
 * VMSet. Um card por cliente (o envio mais recente), respeitando o filtro de loja.
 */
export function regularizedFromDispatches(dispatches: DispatchRecord[], openTitleIds: Set<string>, stores: string[] = []): Regularized[] {
  const byCpf = new Map<string, Regularized>();
  const ordered = [...dispatches].sort((a, b) => (b.sentAt ?? "").localeCompare(a.sentAt ?? ""));
  for (const item of ordered) {
    if (!DELIVERED_LIKE.has(item.status) || !item.titleIds.length) continue;
    const store = (item.storeCode ?? "").replace(/^0+(?=\d)/, "");
    if (stores.length && !stores.includes(store)) continue;
    if (item.titleIds.some((id) => openTitleIds.has(id))) continue;
    if (byCpf.has(item.cpf)) continue;
    byCpf.set(item.cpf, { cpf: item.cpf, name: item.customerName, store: item.storeName ?? "", amount: round2(item.amount), titles: item.titleIds.length, callNumber: item.callNumber, sentAt: item.sentAt });
  }
  return [...byCpf.values()];
}

/** Indicadores da etapa na régua: aptos hoje, bloqueados (número inválido / já receberam) e já disparados. */
export function stageIndicators(
  groups: CustomerGroup[],
  rule: StageRule,
  now: Date,
  dispatched: number,
  isFlagged: (phone: string) => boolean = () => false,
  alreadyCalledPhones?: Set<string>
): PlanSummary & { dispatched: number } {
  return { ...summarizePlan(planCampaign(groups, rule, now, { isFlagged, alreadyCalledPhones })), dispatched };
}

/** Atalhos do estágio: filtro pronto em /financeiro/inadimplentes e chamada sugerida para a campanha. */
export function stageShortcuts(id: PipelineStageId, criticalDays = CRITICAL_DAYS): { query: string | null; call: CallNumber | null } {
  switch (id) {
    case "pre_due": return { query: "maxDaysLate=0", call: null };
    case "waiting1": return { query: "stage=none&minDaysLate=1", call: null };
    case "call1": return { query: "stage=none&minDaysLate=1", call: 1 };
    case "waiting2": return { query: "stage=call1", call: null };
    case "call2": return { query: "stage=call1", call: 2 };
    case "call2_sent": return { query: "stage=call2", call: null };
    case "critical": return { query: `minDaysLate=${criticalDays}`, call: 2 };
    default: return { query: null, call: null };
  }
}

