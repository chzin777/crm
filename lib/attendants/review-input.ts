/** Validação da revisão em lote da auditoria (sem banco: rota POST /api/atendentes/attributions/bulk-review e testes). */
export const BULK_REVIEW_LIMIT = 500;

export function parseBulkReviewBody(body: unknown):
  { ok: true; value: { ids: string[]; approved: boolean; note: string | null } }
  | { ok: false; error: string } {
  if (typeof body !== "object" || body === null) return { ok: false, error: "Corpo da solicitação inválido." };
  const input = body as Record<string, unknown>;
  if (typeof input.approved !== "boolean") return { ok: false, error: "Informe se os atendimentos estão aprovados ou reprovados." };
  if (!Array.isArray(input.ids) || input.ids.some((id) => typeof id !== "string" || !id.trim())) return { ok: false, error: "Selecione ao menos um atendimento." };
  const ids = [...new Set((input.ids as string[]).map((id) => id.trim()))];
  if (!ids.length) return { ok: false, error: "Selecione ao menos um atendimento." };
  if (ids.length > BULK_REVIEW_LIMIT) return { ok: false, error: `Selecione no máximo ${BULK_REVIEW_LIMIT} atendimentos por vez.` };
  if (input.note !== undefined && input.note !== null && typeof input.note !== "string") return { ok: false, error: "Justificativa inválida." };
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (note.length > 500) return { ok: false, error: "A justificativa deve ter até 500 caracteres." };
  return { ok: true, value: { ids, approved: input.approved, note: note || null } };
}
