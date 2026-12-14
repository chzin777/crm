/**
 * NPS em duas notas (sem banco): funil de envio por pesquisa e média composta por cliente.
 * Nota 1 = ATENDIMENTO (pesquisa de 30 min); Nota 2 = PRODUTO_ADAPTACAO (pesquisa de 30 dias).
 * Testado em tests/nps-two-scores.test.ts.
 */
import { NPS_SURVEY_TYPES, isNpsSurveyType, type NpsSurveyType } from "@/lib/nps-scale";
import { groupFailures } from "@/lib/nps-failures";

export type DispatchStatus = "sending" | "sent" | "delivered" | "read" | "failed";
const RANK: Record<DispatchStatus, number> = { sending: 0, sent: 1, delivered: 2, read: 3, failed: -1 };

/** Próximo status do envio pelo webhook (nunca retrocede; lida não volta a entregue). null = não muda. */
export function nextDispatchStatus(current: DispatchStatus, event: string): DispatchStatus | null {
  if (event === "failed") return current === "read" || current === "delivered" || current === "failed" ? null : "failed";
  if (event !== "sent" && event !== "delivered" && event !== "read") return null;
  if (current === "failed") return null;
  return RANK[event] > RANK[current] ? event : null;
}

export const NPS_STEP_LABELS: Record<NpsSurveyType, { short: string; long: string; note: string }> = {
  ATENDIMENTO: { short: "30 min", long: "Pesquisa 30 minutos", note: "Nota 1 · Atendimento (30 min)" },
  PRODUTO_ADAPTACAO: { short: "30 dias", long: "Pesquisa 30 dias", note: "Nota 2 · Produto (30 dias)" },
  ECOMMERCE: { short: "Site", long: "Pesquisa compra no site", note: "Compra no site" },
};

export type FunnelCounts = { sent: number; delivered: number; read: number; failed: number; deliveryRate: number | null; readRate: number | null };
export type FunnelRow = { surveyType: string; status: string; failureReason?: string | null };

const rate = (part: number, total: number) => (total ? Math.round((part / total) * 1000) / 10 : null);

function counts(rows: FunnelRow[]): FunnelCounts {
  // Enviadas = todas as tentativas; entregue inclui lida (toda lida foi entregue); taxas sobre as enviadas.
  const sent = rows.length;
  const read = rows.filter((row) => row.status === "read").length;
  const delivered = rows.filter((row) => row.status === "delivered" || row.status === "read").length;
  const failed = rows.filter((row) => row.status === "failed").length;
  return { sent, delivered, read, failed, deliveryRate: rate(delivered, sent), readRate: rate(read, sent) };
}

/** Funil por pesquisa (30 min e 30 dias) e total, com os motivos de falha mais frequentes. */
// Motivos em português, agrupados pelo código da Meta (lib/nps-failures): `reason` é o título amigável e `key` abre o detalhe.
function failureReasons(rows: FunnelRow[]) {
  return groupFailures(rows).map(({ key, title, hint, code, count, bothVariants }) => ({ key, reason: title, hint, code, count, bothVariants }));
}

export type FailureReason = ReturnType<typeof failureReasons>[number];

export function npsFunnel(rows: FunnelRow[]) {
  return {
    total: counts(rows),
    byType: NPS_SURVEY_TYPES.map((type) => {
      const own = rows.filter((row) => row.surveyType === type);
      return { type, ...counts(own), failures: failureReasons(own) };
    }),
    failures: failureReasons(rows),
  };
}

/** Funil de um conjunto de envios (um recorte de /nps) com os motivos de falha mais frequentes. */
export function funnelOf(rows: FunnelRow[]) {
  return { ...counts(rows), failures: failureReasons(rows) };
}

/* ------------------------------------------------------------------ */
/* Duas notas por cliente                                              */
/* ------------------------------------------------------------------ */

export type ScoreView = "composite" | "note1" | "note2";
export type ScoredAnswer = { contactId: string; surveyType: string; score: number; answeredAt: Date | string; store?: string | null; person?: string | null };

export type CustomerScores = {
  contactId: string;
  note1: number | null;
  note2: number | null;
  /** (Nota 1 + Nota 2) / 2 com as duas; senão a nota respondida. */
  composite: number;
  store: string | null;
  person: string | null;
  lastAnsweredAt: string;
};

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Por cliente: última Nota 1, última Nota 2 e a média composta; loja/pessoa da resposta mais recente que tem a informação. */
export function customerScores(answers: ScoredAnswer[]): CustomerScores[] {
  const byContact = new Map<string, ScoredAnswer[]>();
  for (const answer of answers) {
    // Nota 1 e Nota 2 são da loja física; a pesquisa da compra no site tem a própria aba em /nps.
    if (!isNpsSurveyType(answer.surveyType) || answer.surveyType === "ECOMMERCE" || !Number.isFinite(answer.score)) continue;
    byContact.set(answer.contactId, [...(byContact.get(answer.contactId) ?? []), answer]);
  }
  return [...byContact].map(([contactId, list]) => {
    const sorted = [...list].sort((a, b) => new Date(a.answeredAt).getTime() - new Date(b.answeredAt).getTime());
    let note1: number | null = null;
    let note2: number | null = null;
    let store: string | null = null;
    let person: string | null = null;
    for (const item of sorted) {
      if (item.surveyType === "ATENDIMENTO") note1 = item.score;
      else note2 = item.score;
      store = item.store ?? store;
      person = item.person ?? person;
    }
    const composite = note1 !== null && note2 !== null ? round1((note1 + note2) / 2) : (note1 ?? note2)!;
    return { contactId, note1, note2, composite, store, person, lastAnsweredAt: new Date(sorted[sorted.length - 1].answeredAt).toISOString() };
  }).sort((a, b) => b.lastAnsweredAt.localeCompare(a.lastAnsweredAt));
}

export const scoreOf = (customer: CustomerScores, view: ScoreView) => (view === "note1" ? customer.note1 : view === "note2" ? customer.note2 : customer.composite);

/**
 * Indicadores sobre notas que podem ter casas decimais (média composta): promotor ≥ 9, detrator ≤ 6, neutro no meio
 * (ex.: 6,5 e 8,5 são neutros). NPS = % promotores − % detratores.
 */
export function npsFromValues(values: number[]) {
  const valid = values.filter((value) => Number.isFinite(value) && value >= 0 && value <= 10);
  const promoters = valid.filter((value) => value >= 9).length;
  const detractors = valid.filter((value) => value <= 6).length;
  const sum = valid.reduce((total, value) => total + value, 0);
  return {
    count: valid.length,
    sum: round1(sum),
    average: valid.length ? round1(sum / valid.length) : null,
    nps: valid.length ? Math.round(((promoters - detractors) / valid.length) * 100) : null,
    promoters,
    neutrals: valid.length - promoters - detractors,
    detractors,
  };
}

/** Ranking por loja ou pessoa na visão escolhida (composta, só Nota 1 ou só Nota 2). */
export function rankBy(customers: CustomerScores[], view: ScoreView, key: (customer: CustomerScores) => string | null, limit = 20) {
  const groups = new Map<string, number[]>();
  for (const customer of customers) {
    const name = key(customer);
    const value = scoreOf(customer, view);
    if (name && value !== null) groups.set(name, [...(groups.get(name) ?? []), value]);
  }
  return [...groups].map(([name, values]) => ({ name, ...npsFromValues(values) })).sort((a, b) => b.count - a.count || (b.nps ?? -999) - (a.nps ?? -999)).slice(0, limit);
}
