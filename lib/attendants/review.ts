import "server-only";
import { prisma } from "@/lib/prisma";
import { syncAttendancePoints } from "@/lib/brasil-points/engine";

/**
 * Decisão do gestor na auditoria de /atendentes (individual ou em lote), numa única transação:
 * grava manualDecision (trava: a IA e o re-sync do VMSet nunca mais mudam o resultado), quem revisou, quando e a trilha
 * de auditoria. Meta, faturamento e premiação são calculados de manualDecision a cada leitura, então mudam na hora.
 * Depois do commit, o Brasil Points credita (aprovado) ou estorna (reprovado), sempre idempotente.
 */
export async function reviewAttributions(input: { ids: string[]; approved: boolean; note: string | null; actorId: string }) {
  const reviewed = await prisma.$transaction(async (tx) => {
    const rows = await tx.attendanceSaleAttribution.findMany({ where: { id: { in: input.ids }, saleKey: { not: null } }, select: { id: true, manualDecision: true } });
    if (!rows.length) return [];
    const reviewedAt = new Date();
    await tx.attendanceSaleAttribution.updateMany({
      where: { id: { in: rows.map((row) => row.id) } },
      data: { manualDecision: input.approved, reviewNote: input.note, reviewedById: input.actorId, reviewedAt },
    });
    await tx.attendanceSaleAttributionAudit.createMany({
      data: rows.map((row) => ({ attributionId: row.id, actorId: input.actorId, previousDecision: row.manualDecision, decision: input.approved, note: input.note })),
    });
    return rows.map((row) => row.id);
  });
  let points = 0;
  try {
    points = await syncAttendancePoints(reviewed);
  } catch (error) {
    // A decisão já está salva; o ciclo de 10 min do Brasil Points (runBrasilPoints) reconcilia os pontos.
    console.error("[atendentes] falha ao lançar Brasil Points da auditoria:", error);
  }
  return { reviewed, skipped: input.ids.length - reviewed.length, points };
}
