/**
 * Recortes do NPS por gatilho (regras puras: API e tela de /nps). Testado em tests/nps-segments.test.ts.
 * - atendimento: pesquisa ao encerrar a conversa no /chat (clientes e leads que só tiraram dúvida);
 * - pedido: 30 minutos após a compra/pedido no VMSet (automação);
 * - adaptacao: produto e adaptação, 30 dias após a compra (automação);
 * - site: compra e entrega pela loja online, 2 dias depois de o pedido do site ser concluído.
 */
import { npsFromValues } from "@/lib/nps-funnel";

export type NpsSegmentId = "atendimento" | "pedido" | "adaptacao" | "site";

export const NPS_SEGMENTS: { id: NpsSegmentId; label: string; trigger: string; description: string; surveyType: string; source: string | null }[] = [
  {
    id: "atendimento", label: "Atendimento", trigger: "Ao encerrar o atendimento",
    description: "Enviada quando a conversa é encerrada no Atendimento: clientes e leads que só tiraram dúvida.",
    surveyType: "ATENDIMENTO", source: "chat",
  },
  {
    id: "pedido", label: "30 min após o pedido", trigger: "30 minutos após a compra",
    description: "Enviada pela automação 30 minutos depois da compra ou pedido registrado no VMSet.",
    surveyType: "ATENDIMENTO", source: "automacao",
  },
  {
    id: "adaptacao", label: "30 dias após a compra", trigger: "30 dias após a compra",
    description: "Produto e adaptação: enviada pela automação 30 dias depois da compra.",
    surveyType: "PRODUTO_ADAPTACAO", source: null,
  },
  {
    id: "site", label: "Compra no site", trigger: "2 dias após o pedido do site ser concluído",
    description: "Experiência de comprar e receber pela loja online: enviada 2 dias depois de o pedido do site ser concluído.",
    surveyType: "ECOMMERCE", source: null,
  },
];

export const isNpsSegment = (value: unknown): value is NpsSegmentId => NPS_SEGMENTS.some((segment) => segment.id === value);

/** Recorte de uma pesquisa ou envio (tipo + origem). */
export function segmentOf(row: { surveyType: string; source?: string | null }): NpsSegmentId | null {
  if (row.surveyType === "PRODUTO_ADAPTACAO") return "adaptacao";
  if (row.surveyType === "ECOMMERCE") return "site";
  if (row.surveyType !== "ATENDIMENTO") return null;
  return row.source === "automacao" ? "pedido" : "atendimento";
}

/** Filtro do banco (NpsFeedback e nps_dispatches) para um recorte. */
export function segmentWhere(id: NpsSegmentId) {
  const segment = NPS_SEGMENTS.find((item) => item.id === id)!;
  return { surveyType: segment.surveyType, ...(segment.source ? { source: segment.source } : {}) };
}

/** Cliente (já comprou na loja ou no site) ou lead (ainda sem compra). */
export const customerKind = (contact: { purchases?: number | null; ecommercePurchases?: number | null } | null | undefined): "cliente" | "lead" =>
  (contact?.purchases ?? 0) > 0 || (contact?.ecommercePurchases ?? 0) > 0 ? "cliente" : "lead";

/** Ranking por resposta (cada pesquisa conta uma vez) dentro de um recorte. */
export function rankAnswers<T extends { score: number }>(answers: T[], key: (answer: T) => string | null | undefined, limit = 20) {
  const groups = new Map<string, number[]>();
  for (const answer of answers) {
    const name = key(answer)?.trim();
    if (name) groups.set(name, [...(groups.get(name) ?? []), answer.score]);
  }
  return [...groups].map(([name, values]) => ({ name, ...npsFromValues(values) })).sort((a, b) => b.count - a.count || (b.nps ?? -999) - (a.nps ?? -999)).slice(0, limit);
}
