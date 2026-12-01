import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildAttendantPipeline, dashboardSections, pipelineStage, teamComparison, type PipelineSource } from "@/lib/attendants/board";
import { resolveAttendantScope, type AttendantGoal } from "@/lib/attendants/performance";

const item = (patch: Partial<PipelineSource> & { id: string }): PipelineSource => ({
  category: "negotiation", customerName: `Cliente ${patch.id}`, attendantId: "ana", aiSummary: null, attendanceAt: "2026-11-10T13:00:00.000Z", reward: null,
  aiStatus: "completed", aiQualified: null, manualDecision: null, targetStore: null, store: null, netAmount: null, ...patch,
});

describe("isolamento por atendente", () => {
  it("atendente comum só vê a si mesmo; pedir outro é 403; gestor escolhe todos ou um", () => {
    expect(resolveAttendantScope({ userId: "ana", manager: false })).toEqual({ ok: true, attendantId: "ana" });
    expect(resolveAttendantScope({ userId: "ana", manager: false, requested: "bia" })).toMatchObject({ ok: false, status: 403 });
    expect(resolveAttendantScope({ userId: "ger", manager: true })).toEqual({ ok: true, attendantId: null });
    expect(resolveAttendantScope({ userId: "ger", manager: true, requested: "thamyres" })).toEqual({ ok: true, attendantId: "thamyres" });
  });

  it("pipeline nunca mostra cliente de outro atendente", () => {
    const columns = buildAttendantPipeline([item({ id: "1" }), item({ id: "2", attendantId: "bia" }), item({ id: "3", attendantId: null })], "ana");
    expect(columns.flatMap((column) => column.cards.map((card) => card.id))).toEqual(["1"]);
  });
});

describe("pipeline exclusivo do atendente (estilo /pipelines)", () => {
  it("colunas fixas e cada atendimento na etapa certa", () => {
    const columns = buildAttendantPipeline([
      item({ id: "inicio", aiStatus: "processing" }),
      item({ id: "qualificado", aiQualified: true }),
      item({ id: "loja", aiStatus: "processing", targetStore: "12" }),
      item({ id: "venda", category: "confirmed", store: "7", netAmount: 1200.5, reward: 25, aiQualified: true, aiSummary: "Comprou multifocal" }),
      item({ id: "validando", category: "validating", aiStatus: "pending", store: "7", netAmount: 300 }),
      item({ id: "perdido", category: "discarded", aiQualified: false }),
    ], "ana");
    expect(columns.map((column) => column.id)).toEqual(["started", "forwarded", "won", "lost"]);
    const ids = Object.fromEntries(columns.map((column) => [column.id, column.cards.map((card) => card.id).sort()]));
    expect(ids).toEqual({ started: ["inicio"], forwarded: ["loja", "qualificado"], won: ["validando", "venda"], lost: ["perdido"] });
    const won = columns.find((column) => column.id === "won")!;
    expect(won.total).toBe(1500.5);
    expect(won.rewards).toBe(25);
    expect(won.cards.find((card) => card.id === "venda")).toMatchObject({ customerName: "Cliente venda", summary: "Comprou multifocal", store: "7", amount: 1200.5, reward: 25, pending: false });
    expect(won.cards.find((card) => card.id === "validando")?.pending).toBe(true);
    // Fora da venda fechada não há valor (ainda não comprou); a loja é a indicada na conversa.
    expect(columns.find((column) => column.id === "forwarded")!.cards.find((card) => card.id === "loja")).toMatchObject({ amount: null, store: "12" });
  });

  it("aprovação manual do gestor vale mais que a IA", () => {
    expect(pipelineStage({ category: "negotiation", aiStatus: "completed", aiQualified: false, manualDecision: true, targetStore: null })).toBe("forwarded");
    expect(pipelineStage({ category: "discarded", aiStatus: "completed", aiQualified: true, manualDecision: false, targetStore: null })).toBe("lost");
  });
});

describe("visão geral × atendente específico (gestor/admin)", () => {
  it("abas por perfil e escopo", () => {
    expect(dashboardSections({ manager: false, attendantId: "ana", canReview: false })).toEqual(["resumo", "pipeline", "vendas"]);
    expect(dashboardSections({ manager: true, attendantId: null, canReview: true })).toEqual(["resumo", "vendas", "auditoria"]);
    expect(dashboardSections({ manager: true, attendantId: "thamyres", canReview: true })).toEqual(["resumo", "pipeline", "vendas", "auditoria"]);
    expect(dashboardSections({ manager: true, attendantId: "thamyres", canReview: false })).not.toContain("auditoria");
  });

  it("comparativo da equipe: uma linha por atendente, ordenado por faturamento, com quem precisa de acompanhamento", () => {
    const base = { aiStatus: "completed", manualDecision: null, store: "7", targetStore: null, attendanceAt: "2026-11-10T13:00:00.000Z", saleDate: "2026-11-11" };
    const records = [
      // Ana: 4 qualificados, 2 vendas (R$ 1.000).
      ...["a1", "a2", "a3", "a4"].map((conversationId) => ({ ...base, id: conversationId, conversationId, attendantId: "ana", saleKey: null, aiQualified: true, netAmount: null })),
      { ...base, id: "s1", conversationId: "a1", attendantId: "ana", saleKey: "k1", aiQualified: true, netAmount: 600 },
      { ...base, id: "s2", conversationId: "a2", attendantId: "ana", saleKey: "k2", aiQualified: true, netAmount: 400 },
      // Bia: 4 qualificados, nenhuma venda → conversão bem abaixo da média.
      ...["b1", "b2", "b3", "b4"].map((conversationId) => ({ ...base, id: conversationId, conversationId, attendantId: "bia", saleKey: null, aiQualified: true, netAmount: null })),
    ];
    const goals = new Map<string, AttendantGoal>([["ana", { salesTarget: 2, revenueTarget: null, reward: { mode: "sale", value: 10 } }]]);
    const rows = teamComparison({
      members: [{ id: "bia", name: "Bia" }, { id: "ana", name: "Ana" }, { id: "caio", name: "Caio" }],
      records, monthRecords: records, goals, fallback: { mode: "sale", value: 5 }, today: "2026-11-30",
    });
    expect(rows.map((row) => row.id)).toEqual(["ana", "bia", "caio"]);
    expect(rows[0]).toMatchObject({ attendances: 4, qualifiedAttendances: 4, validSales: 2, revenue: 1000, conversionRate: 50, averageTicket: 500, reward: 20, goalPercent: 100, goalStatus: "achieved", attention: false });
    expect(rows[1]).toMatchObject({ validSales: 0, conversionRate: 0, attention: true });
    expect(rows[2]).toMatchObject({ attendances: 0, validSales: 0, goalStatus: "no_goal", attention: false });
  });

  it("API só manda o comparativo na visão geral do gestor; a tela foca no atendente clicado", () => {
    const route = readFileSync("app/api/atendentes/route.ts", "utf8");
    expect(route).toContain("team: manager && !scope.attendantId");
    const page = readFileSync("components/attendants/AttendantDashboard.tsx", "utf8");
    expect(page).toContain("<TeamRanking rows={data.team} onFocus={focusAttendant} />");
    expect(page).not.toContain("Comparativo da equipe");
    expect(page).toContain('onClick={() => focusAttendant("")}');
    expect(page).toContain("flex-nowrap");
  });
});
