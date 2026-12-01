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

/* ------------------------------------------------------------------ */
/* Etapas configuráveis do pipeline (gatilhos de entrada automática)   */
/* ------------------------------------------------------------------ */

/**
 * Gatilho de entrada automática da etapa, sempre sobre dados que o sistema já avalia:
 * - due: título a vencer ou vencido há no máximo N dias;
 * - late: maior atraso do cliente ≥ N dias;
 * - eligible: apto agora para a Nª chamada da Régua (gatilho em dias, intervalo e ordem das chamadas);
 * - sent: Nª chamada (ou posterior) já registrada — enviada, entregue, lida ou na fila;
 * - regularized: cobrado cujos títulos saíram do aberto no VMSet (pagos/baixados).
 */
export type PipelineTrigger =
  | { kind: "due"; maxDaysLate: number }
  | { kind: "late"; minDays: number }
  | { kind: "eligible"; call: number }
  | { kind: "sent"; call: number }
  | { kind: "regularized" };
export type PipelineTriggerKind = PipelineTrigger["kind"];

/** Etapa do pipeline. `auto: false` = entrada automática desligada (a coluna fica visível, sem clientes). */
export type PipelineStageConfig = { id: string; title: string; trigger: PipelineTrigger; auto: boolean; campaignCall: number | null };

export const MAX_PIPELINE_STAGES = 12;

export const TRIGGER_KINDS: { kind: PipelineTriggerKind; label: string }[] = [
  { kind: "due", label: "Dias em relação ao vencimento" },
  { kind: "late", label: "Atraso mínimo" },
  { kind: "eligible", label: "Apto para chamada da Régua" },
  { kind: "sent", label: "Chamada registrada" },
  { kind: "regularized", label: "Regularizado após cobrança" },
];

/** Pipeline padrão: as 8 etapas originais, com os mesmos critérios (classificação idêntica à versão fixa). */
export function defaultPipelineStages(criticalDays = CRITICAL_DAYS): PipelineStageConfig[] {
  const trigger: Record<PipelineStageId, PipelineTrigger> = {
    pre_due: { kind: "due", maxDaysLate: 0 },
    waiting1: { kind: "late", minDays: 1 },
    call1: { kind: "eligible", call: 1 },
    waiting2: { kind: "sent", call: 1 },
    call2: { kind: "eligible", call: 2 },
    call2_sent: { kind: "sent", call: 2 },
    critical: { kind: "late", minDays: criticalDays },
    paid: { kind: "regularized" },
  };
  const campaign: Partial<Record<PipelineStageId, number>> = { call1: 1, call2: 2, critical: 2 };
  return PIPELINE_STAGES.map((stage) => ({ id: stage.id, title: stage.title, trigger: trigger[stage.id], auto: true, campaignCall: campaign[stage.id] ?? null }));
}

/** Gatilho em texto curto para o cabeçalho da coluna e o editor. */
export function pipelineTriggerText(trigger: PipelineTrigger) {
  switch (trigger.kind) {
    case "due": return trigger.maxDaysLate <= 0 ? "A vencer ou vence hoje" : `A vencer ou até ${trigger.maxDaysLate} dia(s) de atraso`;
    case "late": return `Atraso de ${trigger.minDays} dia(s) ou mais`;
    case "eligible": return `Apto para a ${trigger.call}ª chamada (gatilho e intervalo da Régua)`;
    case "sent": return `${trigger.call}ª chamada registrada (ou posterior)`;
    case "regularized": return "Cobrado e título saiu do aberto (pago/baixado)";
  }
}

const intIn = (value: unknown, min: number, max: number) => {
  const number = Math.round(Number(value));
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : null;
};

/** Configuração recebida (tela/banco) → etapas válidas, ou o erro para o usuário. Sem entrada válida: erro. */
export function sanitizePipelineStages(input: unknown, maxCall = MAX_CALLS): { ok: true; stages: PipelineStageConfig[] } | { ok: false; error: string } {
  if (!Array.isArray(input) || !input.length) return { ok: false, error: "O pipeline precisa de pelo menos uma etapa." };
  if (input.length > MAX_PIPELINE_STAGES) return { ok: false, error: `Use no máximo ${MAX_PIPELINE_STAGES} etapas.` };
  const stages: PipelineStageConfig[] = [];
  const ids = new Set<string>();
  for (const [index, raw] of input.entries()) {
    const item = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
    const title = typeof item.title === "string" ? item.title.trim().slice(0, 40) : "";
    if (!title) return { ok: false, error: `Dê um nome para a etapa ${index + 1}.` };
    let id = typeof item.id === "string" && /^[a-z0-9_-]{1,40}$/i.test(item.id) ? item.id : `etapa-${index + 1}`;
    while (ids.has(id)) id = `${id}-${index + 1}`;
    ids.add(id);
    const rawTrigger = (typeof item.trigger === "object" && item.trigger !== null ? item.trigger : {}) as Record<string, unknown>;
    let trigger: PipelineTrigger;
    if (rawTrigger.kind === "due") {
      const max = intIn(rawTrigger.maxDaysLate, 0, 365);
      if (max === null) return { ok: false, error: `Informe os dias do gatilho de "${title}".` };
      trigger = { kind: "due", maxDaysLate: max };
    } else if (rawTrigger.kind === "late") {
      const min = intIn(rawTrigger.minDays, 1, 3650);
      if (min === null) return { ok: false, error: `Informe o atraso mínimo de "${title}".` };
      trigger = { kind: "late", minDays: min };
    } else if (rawTrigger.kind === "eligible" || rawTrigger.kind === "sent") {
      const call = intIn(rawTrigger.call, 1, maxCall);
      if (call === null) return { ok: false, error: `Escolha a chamada do gatilho de "${title}".` };
      trigger = { kind: rawTrigger.kind, call };
    } else if (rawTrigger.kind === "regularized") {
      if (stages.some((stage) => stage.trigger.kind === "regularized")) return { ok: false, error: "Só uma etapa pode receber os regularizados." };
      trigger = { kind: "regularized" };
    } else {
      return { ok: false, error: `Escolha o gatilho de "${title}".` };
    }
    const campaignCall = item.campaignCall === null || item.campaignCall === undefined || item.campaignCall === "" ? null : intIn(item.campaignCall, 1, maxCall);
    stages.push({ id, title, trigger, auto: item.auto !== false, campaignCall: trigger.kind === "regularized" ? null : campaignCall });
  }
  return { ok: true, stages };
}

const hasCallFrom = (group: CustomerGroup, call: number) =>
  group.titles.some((title) => Object.keys(title.calls).some((key) => Number(key) >= call && title.calls[Number(key)]));

/** O cliente (títulos em aberto) atende ao gatilho? Regularizado nunca casa aqui: vem dos envios, não do aberto. */
export function matchesTrigger(group: CustomerGroup, trigger: PipelineTrigger, rules: Map<number, StageRule>, now: Date) {
  switch (trigger.kind) {
    case "due": return group.daysLate <= trigger.maxDaysLate;
    case "late": return group.daysLate >= trigger.minDays;
    case "sent": return hasCallFrom(group, trigger.call);
    case "eligible": {
      const rule = rules.get(trigger.call);
      return !!rule && group.titles.some((title) => titleEligibility(title, rule, now) === true);
    }
    case "regularized": return false;
  }
}

/**
 * Etapa do cliente: das etapas com entrada automática, vale a MAIS À DIREITA cujo gatilho ele atende (o pipeline
 * avança da esquerda para a direita). null = não se encaixa em nenhuma etapa configurada.
 */
export function classifyCustomer(group: CustomerGroup, stages: PipelineStageConfig[], rules: Map<number, StageRule>, now: Date): string | null {
  for (let index = stages.length - 1; index >= 0; index -= 1) {
    const stage = stages[index];
    if (stage.auto && matchesTrigger(group, stage.trigger, rules, now)) return stage.id;
  }
  return null;
}

const rulesMap = (rules: PipelineRules) => new Map<number, StageRule>([[1, rules.call1], [2, rules.call2]]);

/**
 * Estágio do cliente no pipeline padrão: atraso crítico tem prioridade; depois a chamada mais avançada que ele
 * recebeu ou pode receber agora (2ª apta → "2ª Chamada"; recebeu a 1ª e espera o intervalo → "Aguardando 2ª").
 */
export function customerStage(group: CustomerGroup, rules: PipelineRules, now: Date): Exclude<PipelineStageId, "paid"> {
  return (classifyCustomer(group, defaultPipelineStages(rules.criticalDays), rulesMap(rules), now) ?? "pre_due") as Exclude<PipelineStageId, "paid">;
}

/** Atalhos da etapa configurada: filtro em /financeiro/inadimplentes conforme o gatilho e a campanha escolhida. */
export function triggerShortcuts(stage: Pick<PipelineStageConfig, "trigger" | "campaignCall">): { query: string | null; call: number | null } {
  const { trigger } = stage;
  const query =
    trigger.kind === "due" ? `maxDaysLate=${trigger.maxDaysLate}`
      : trigger.kind === "late" ? `minDaysLate=${trigger.minDays}`
        : trigger.kind === "eligible" ? (trigger.call === 1 ? "stage=none" : trigger.call === 2 ? "stage=call1" : "stage=call2")
          : trigger.kind === "sent" ? (trigger.call === 1 ? "stage=call1" : "stage=call2")
            : null;
  return { query, call: stage.campaignCall };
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

/** Colunas do pipeline padrão (compatibilidade): mesmo cálculo de buildConfiguredPipeline com as 8 etapas originais. */
export function buildBillingPipeline(groups: CustomerGroup[], rules: PipelineRules, now: Date, regularized: Regularized[] = [], limit = 30) {
  return buildConfiguredPipeline(groups, defaultPipelineStages(rules.criticalDays), rulesMap(rules), now, regularized, limit).columns;
}

export type ConfiguredColumn = PipelineStageConfig & { hint: string; customers: number; titles: number; amount: number; cards: PipelineCard[] };

/**
 * Colunas das etapas configuradas, na ordem (esquerda → direita), com quantidade de clientes/títulos, soma em aberto
 * (R$) e os cards (maiores valores primeiro, até `limit`). `unassigned` = clientes que não casaram com nenhuma etapa.
 */
export function buildConfiguredPipeline(groups: CustomerGroup[], stages: PipelineStageConfig[], rules: Map<number, StageRule>, now: Date, regularized: Regularized[] = [], limit = 30) {
  const buckets = new Map<string, CustomerGroup[]>(stages.map((stage) => [stage.id, []]));
  let unassigned = 0;
  for (const group of groups) {
    const id = classifyCustomer(group, stages, rules, now);
    if (id) buckets.get(id)!.push(group);
    else unassigned += 1;
  }
  const columns = stages.map((stage): ConfiguredColumn => {
    const hint = pipelineTriggerText(stage.trigger);
    if (stage.trigger.kind === "regularized") {
      const cards = stage.auto ? [...regularized].sort((a, b) => b.amount - a.amount) : [];
      return {
        ...stage, hint, customers: cards.length, titles: cards.reduce((sum, item) => sum + item.titles, 0), amount: round2(cards.reduce((sum, item) => sum + item.amount, 0)),
        cards: cards.slice(0, limit).map((item): PipelineCard => ({ cpf: item.cpf, name: item.name, store: item.store, amount: item.amount, titles: item.titles, daysLate: 0, oldestDue: null, phoneValid: true, callStatus: `${item.callNumber}ª chamada · regularizado` })),
      };
    }
    const list = [...buckets.get(stage.id)!].sort((a, b) => b.amount - a.amount);
    return {
      ...stage,
      hint,
      customers: list.length,
      titles: list.reduce((sum, group) => sum + group.titles.length, 0),
      amount: round2(list.reduce((sum, group) => sum + group.amount, 0)),
      cards: list.slice(0, limit).map((group): PipelineCard => ({
        cpf: group.cpf, name: group.name, store: group.store, amount: group.amount, titles: group.titles.length, daysLate: group.daysLate, oldestDue: group.oldestDue,
        phoneValid: pickBillingPhone(group.mobile, group.phone).ok, callStatus: lastCall(group),
      })),
    };
  });
  return { columns, unassigned };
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

