/** Validação da meta mensal do atendente (sem banco: rota PUT /api/atendentes/goals e testes). */
export function parseGoalBody(body: unknown):
  { ok: true; value: { userId: string; month: string; salesTarget: number | null; revenueTarget: number | null; rewardMode: "sale" | "percentage" | null; rewardValue: number | null } }
  | { ok: false; error: string } {
  if (typeof body !== "object" || body === null) return { ok: false, error: "Corpo da solicitação inválido." };
  const input = body as Record<string, unknown>;
  const userId = typeof input.userId === "string" ? input.userId.trim() : "";
  const month = typeof input.month === "string" ? input.month : "";
  if (!userId) return { ok: false, error: "Escolha o atendente." };
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { ok: false, error: "Mês inválido." };
  const optional = (value: unknown) => (value === null || value === undefined || value === "" ? null : typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : Number.NaN);
  const salesTarget = optional(input.salesTarget);
  const revenueTarget = optional(input.revenueTarget);
  const rewardValue = optional(input.rewardValue);
  if (Number.isNaN(salesTarget) || (salesTarget !== null && !Number.isInteger(salesTarget)) || (salesTarget ?? 0) > 100_000) return { ok: false, error: "A meta de vendas deve ser um número inteiro de vendas." };
  if (Number.isNaN(revenueTarget) || (revenueTarget ?? 0) > 100_000_000) return { ok: false, error: "Informe um faturamento válido." };
  if (salesTarget === null && revenueTarget === null) return { ok: false, error: "Defina a meta de vendas, de faturamento ou as duas." };
  const rewardMode = input.rewardMode === "sale" || input.rewardMode === "percentage" ? input.rewardMode : null;
  if (input.rewardMode !== undefined && input.rewardMode !== null && input.rewardMode !== "" && !rewardMode) return { ok: false, error: "Regra de premiação inválida." };
  if (Number.isNaN(rewardValue) || (rewardMode === "percentage" && (rewardValue ?? 0) > 100) || (rewardValue ?? 0) > 1_000_000) return { ok: false, error: "Informe um valor de premiação válido." };
  if ((rewardMode === null) !== (rewardValue === null)) return { ok: false, error: "Informe a regra e o valor da premiação (ou deixe os dois em branco para usar a regra geral)." };
  return { ok: true, value: { userId, month, salesTarget, revenueTarget: revenueTarget === null ? null : Math.round(revenueTarget * 100) / 100, rewardMode, rewardValue } };
}
