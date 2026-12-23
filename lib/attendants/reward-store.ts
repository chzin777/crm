import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { RewardRule } from "@/lib/attendants/reward";

/**
 * Regra "a cada R$ X vendidos, ganha R$ Y". Fica em CrmWorkspaceData (uma chave por meta) porque as colunas de
 * premiação só aceitam 'sale' e 'percentage'; nelas fica gravado o percentual equivalente.
 */
const PREFIX = "atendentes:premiacao-bloco:";
export const GENERAL_BLOCK = `${PREFIX}geral`;
export const goalBlockKey = (month: string, userId: string) => `${PREFIX}${month}:${userId}`;

function parse(value: unknown): RewardRule | null {
  const rule = value as { value?: unknown; step?: unknown } | null;
  return typeof rule?.value === "number" && typeof rule.step === "number" && rule.step > 0 ? { mode: "block", value: rule.value, step: rule.step } : null;
}

export async function readGeneralBlock() {
  const row = await prisma.crmWorkspaceData.findUnique({ where: { key: GENERAL_BLOCK }, select: { value: true } });
  return parse(row?.value);
}

/** Regras por bloco das metas do mês: userId → regra. */
export async function readGoalBlocks(month: string) {
  const prefix = goalBlockKey(month, "");
  const rows = await prisma.crmWorkspaceData.findMany({ where: { key: { startsWith: prefix } }, select: { key: true, value: true } });
  return new Map(rows.flatMap((row) => {
    const rule = parse(row.value);
    return rule ? [[row.key.slice(prefix.length), rule] as const] : [];
  }));
}

/** Grava a regra por bloco (ou a retira, quando a premiação passa a ser de outro tipo). Usar na mesma transação da meta. */
export function saveBlock(key: string, rule: { value: number; step: number } | null) {
  if (!rule) return prisma.crmWorkspaceData.deleteMany({ where: { key } });
  const value = { value: rule.value, step: rule.step } satisfies Prisma.InputJsonValue;
  return prisma.crmWorkspaceData.upsert({ where: { key }, create: { key, value }, update: { value } });
}

/** Regra própria da meta: a por bloco vence a das colunas. */
export function ownReward(goal: { rewardMode: string | null; rewardValue: { toString(): string } | null }, block: RewardRule | undefined): RewardRule | null {
  if (goal.rewardValue === null || (goal.rewardMode !== "sale" && goal.rewardMode !== "percentage")) return null;
  return block ?? { mode: goal.rewardMode, value: Number(goal.rewardValue) };
}
