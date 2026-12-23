/** Regra de premiação do atendente (pura: telas, rotas e testes usam o mesmo cálculo). */
export type RewardMode = "sale" | "percentage" | "block";
/** sale: R$ `value` por venda; percentage: `value` % do faturamento; block: R$ `value` a cada R$ `step` completos no mês. */
export type RewardRule = { mode: RewardMode; value: number; step?: number | null };

export const MAX_STEP = 100_000_000;
const cents = (value: number) => Math.round(value * 100);

/** Blocos completos do faturamento: R$ 29.999,99 com bloco de R$ 10.000 = 2. */
export function rewardBlocks(step: number | null | undefined, revenue: number) {
  return step && step > 0 ? Math.max(0, Math.floor(cents(revenue) / cents(step))) : 0;
}

/** Premiação das vendas válidas (líquidas de devolução). */
export function rewardFor(rule: RewardRule, actual: { validSales: number; revenue: number }) {
  if (rule.mode === "block") return cents(rule.value * rewardBlocks(rule.step, actual.revenue)) / 100;
  return rule.mode === "sale" ? cents(rule.value * actual.validSales) / 100 : Math.round(cents(actual.revenue) * rule.value / 100) / 100;
}

/** Quanto falta vender para o próximo prêmio (só na regra por bloco). */
export function toNextReward(rule: RewardRule | null, revenue: number) {
  if (rule?.mode !== "block" || !rule.step) return null;
  return (cents(rule.step) * (rewardBlocks(rule.step, revenue) + 1) - cents(revenue)) / 100;
}

/** Percentual equivalente ao bloco (50 a cada 10.000 = 0,5%): é o que fica na coluna antiga, para uma versão anterior do app. */
export const equivalentPercent = (rule: { value: number; step: number }) => Math.round(rule.value / rule.step * 1_000_000) / 10_000;

/** Valida valor e bloco; devolve a mensagem de erro ou null. */
export function rewardError(mode: RewardMode, value: number | null, step: number | null): { field: "reward" | "step"; error: string } | null {
  if (mode === "block" && (step === null || !Number.isFinite(step) || step < 1 || step > MAX_STEP)) return { field: "step", error: "Informe a cada quantos reais vendidos o prêmio sai." };
  if (value === null || !Number.isFinite(value) || value < 0) return { field: "reward", error: "Informe o valor da premiação." };
  if (mode === "percentage" && value > 100) return { field: "reward", error: "O percentual vai de 0 a 100." };
  if (value > 1_000_000) return { field: "reward", error: "Valor de premiação muito alto." };
  if (mode === "block" && value > step!) return { field: "reward", error: "O prêmio não pode ser maior que o valor vendido." };
  return null;
}
