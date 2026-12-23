import { rewardError, type RewardMode } from "@/lib/attendants/reward";

/** Validação da meta mensal do atendente (sem banco: rota PUT /api/atendentes/goals e testes). */
export function parseGoalBody(body: unknown):
  { ok: true; value: { userId: string; month: string; salesTarget: number | null; revenueTarget: number | null; rewardMode: RewardMode | null; rewardValue: number | null; rewardStep: number | null } }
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
  const rewardMode = input.rewardMode === "sale" || input.rewardMode === "percentage" || input.rewardMode === "block" ? input.rewardMode : null;
  const rewardStep = rewardMode === "block" ? optional(input.rewardStep) : null;
  if (input.rewardMode !== undefined && input.rewardMode !== null && input.rewardMode !== "" && !rewardMode) return { ok: false, error: "Regra de premiação inválida." };
  if (Number.isNaN(rewardValue) || (rewardMode === "percentage" && (rewardValue ?? 0) > 100) || (rewardValue ?? 0) > 1_000_000) return { ok: false, error: "Informe um valor de premiação válido." };
  if ((rewardMode === null) !== (rewardValue === null)) return { ok: false, error: "Informe a regra e o valor da premiação (ou deixe os dois em branco para usar a regra geral)." };
  const invalid = rewardMode ? rewardError(rewardMode, rewardValue, rewardStep) : null;
  if (invalid) return { ok: false, error: invalid.error };
  return { ok: true, value: { userId, month, salesTarget, revenueTarget: revenueTarget === null ? null : Math.round(revenueTarget * 100) / 100, rewardMode, rewardValue, rewardStep } };
}

export type GoalFormField = "userId" | "sales" | "revenue" | "reward" | "step";
/** Texto do campo ("1.500,50", "60", "") → número, null (vazio) ou NaN (inválido). */
export const goalNumber = (text: string) => {
  const clean = text.trim();
  if (!clean) return null;
  // "1.500,50" e "80.000" (pontos de milhar) viram 1500.5 e 80000; "80000.5" segue como decimal.
  const normalized = clean.includes(",") ? clean.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(clean) ? clean.replace(/\./g, "") : clean;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : Number.NaN;
};

/** Erros por campo do formulário "Definir meta do atendente" (mesmas regras de parseGoalBody, antes de enviar). */
export function goalFormErrors(form: { userId: string; sales: string; revenue: string; customReward: boolean; mode: RewardMode; value: string; step?: string }) {
  const errors: Partial<Record<GoalFormField, string>> = {};
  if (!form.userId) errors.userId = "Escolha o atendente.";
  const sales = goalNumber(form.sales);
  const revenue = goalNumber(form.revenue);
  if (sales !== null && (Number.isNaN(sales) || sales < 0 || !Number.isInteger(sales) || sales > 100_000)) errors.sales = "Use um número inteiro de vendas.";
  if (revenue !== null && (Number.isNaN(revenue) || revenue < 0 || revenue > 100_000_000)) errors.revenue = "Informe um valor em reais válido.";
  if (sales === null && revenue === null) errors.sales = "Defina a meta de vendas, de faturamento ou as duas.";
  if (form.customReward) {
    const invalid = rewardError(form.mode, goalNumber(form.value), goalNumber(form.step ?? ""));
    if (invalid) errors[invalid.field] = invalid.error;
  }
  return errors;
}
