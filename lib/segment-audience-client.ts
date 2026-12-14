/**
 * Público de segmentos salvos (/segmentos) no navegador: monta o pedido para /api/segments/audience com as mesmas
 * regras do assistente de campanhas de WhatsApp (critérios por nome, lojas "store-N" e segmentos de planilha).
 */
export interface AudienceSegment {
  id: string;
  nome: string;
  modoPublico?: "criterios" | "contatos";
  criterios?: string[];
  contatosSelecionados?: string[];
}

export interface AudienceCriterionDef {
  id: string;
  nome: string;
  tipo: "geral" | "loja";
  inativo?: boolean;
  regras?: { campo: string; operador: string; valor?: string; valor2?: string }[];
  combinar?: "all" | "any";
}

export const PRESET_AUDIENCE_CRITERIA: AudienceCriterionDef[] = [
  { id: "criteria-30d", nome: "Comprou nos últimos 30 dias", tipo: "geral" },
  { id: "criteria-90d", nome: "Comprou nos últimos 90 dias", tipo: "geral" },
  { id: "criteria-180d", nome: "Comprou nos últimos 180 dias", tipo: "geral" },
  { id: "criteria-inactive-180d", nome: "Sem compra há mais de 180 dias", tipo: "geral" },
  { id: "criteria-no-nps", nome: "Ainda não respondeu ao NPS", tipo: "geral" },
  { id: "criteria-low-nps", nome: "Recebeu NPS abaixo de 7", tipo: "geral" },
  { id: "criteria-valid-phone", nome: "Telefone válido", tipo: "geral" },
  { id: "criteria-valid-email", nome: "E-mail válido", tipo: "geral" },
];

/** Critério pelo nome gravado no segmento (aceita o formato antigo "Loja: 12" e lojas excluídas). */
function findCriterion(name: string, criteria: AudienceCriterionDef[]): AudienceCriterionDef | undefined {
  const legacyName = name.replace(/^Loja:\s*/i, "Loja ");
  const criterion = criteria.find((candidate) => candidate.nome === name || candidate.nome === legacyName);
  if (criterion) return criterion;
  const deletedStore = /^Loja (\d+)$/i.exec(legacyName);
  return deletedStore ? { id: `store-${deletedStore[1]}`, nome: legacyName, tipo: "loja" } : undefined;
}

/** IDs únicos dos contatos dos segmentos escolhidos. */
export async function resolveSegmentContactIds(segments: AudienceSegment[], criteria: AudienceCriterionDef[]): Promise<string[]> {
  const groups: Record<string, AudienceCriterionDef[]> = {};
  const contactGroups: Record<string, string[]> = {};
  const contactCriteria: Record<string, AudienceCriterionDef[]> = {};
  for (const segment of segments) {
    const resolved = (segment.criterios ?? []).map((name) => findCriterion(name, criteria));
    if (resolved.some((item) => !item)) throw new Error(`Um critério do segmento "${segment.nome}" não existe mais. Revise o segmento em /segmentos.`);
    if (segment.modoPublico === "contatos") {
      contactGroups[segment.id] = segment.contatosSelecionados ?? [];
      if (resolved.length > 0) contactCriteria[segment.id] = resolved as AudienceCriterionDef[];
      continue;
    }
    groups[segment.id] = resolved as AudienceCriterionDef[];
  }
  const response = await fetch("/api/segments/audience", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ groups, contactGroups, contactCriteria, includeRecipients: true }),
  });
  const body = (await response.json().catch(() => null)) as { recipients?: Record<string, { id: string }[]>; error?: string } | null;
  if (!response.ok || !body?.recipients) throw new Error(body?.error ?? "Não foi possível calcular o público dos segmentos.");
  return [...new Set(Object.values(body.recipients).flat().map((recipient) => recipient.id))];
}
