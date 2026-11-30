import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  businessDaysBetween, categorizeRecords, dailyEvolution, goalProgress, negotiationBreakdown, npsSummary, remainingLabel, resolveAttendantScope,
  rewardFor, storeRanking, type PerformanceRecord,
} from "@/lib/attendants/performance";
import { parseGoalBody } from "@/lib/attendants/goal-input";

const money = (value: number) => `R$ ${value.toFixed(2)}`;
const record = (id: string, fields: Partial<PerformanceRecord>): PerformanceRecord => ({
  id, conversationId: `c-${id}`, saleKey: null, attendantId: "thamyres", attendanceAt: "2026-11-10T14:00:00.000Z", saleDate: null,
  store: null, targetStore: null, netAmount: null, aiStatus: "completed", aiQualified: true, manualDecision: null, ...fields,
});

describe("isolamento por perfil (RBAC)", () => {
  it("atendente só vê a si mesma, mesmo pedindo outro attendantId (403)", () => {
    expect(resolveAttendantScope({ userId: "thamyres", manager: false })).toEqual({ ok: true, attendantId: "thamyres" });
    expect(resolveAttendantScope({ userId: "thamyres", manager: false, requested: "thamyres" })).toEqual({ ok: true, attendantId: "thamyres" });
    expect(resolveAttendantScope({ userId: "thamyres", manager: false, requested: "outra" })).toMatchObject({ ok: false, status: 403 });
    expect(resolveAttendantScope({ userId: "thamyres", manager: false, requested: "  " })).toEqual({ ok: true, attendantId: "thamyres" });
  });

  it("gestor vê a equipe toda ou um atendente escolhido", () => {
    expect(resolveAttendantScope({ userId: "gestor", manager: true })).toEqual({ ok: true, attendantId: null });
    expect(resolveAttendantScope({ userId: "gestor", manager: true, requested: "thamyres" })).toEqual({ ok: true, attendantId: "thamyres" });
  });

  it("a rota aplica o escopo em todas as consultas e o detalhe barra atendimento de colega", () => {
    const route = readFileSync(join(process.cwd(), "app/api/atendentes/route.ts"), "utf8");
    expect(route).toContain("resolveAttendantScope({ userId: guard.user.id, manager, requested: url.searchParams.get(\"attendantId\") })");
    expect(route).toContain("if (!scope.ok) return Response.json({ error: scope.error }, { status: scope.status });");
    expect(route.match(/\.\.\.attendantFilter/g)?.length).toBe(2);
    expect(route).toContain("...(scope.attendantId ? { userId: scope.attendantId } : {})");
    expect(route).toContain("...(scope.attendantId ? { attendantId: scope.attendantId } : { attendantId: { not: null } })");
    const detail = readFileSync(join(process.cwd(), "app/api/atendentes/[id]/route.ts"), "utf8");
    expect(detail).toContain("where: { id, ...(manager ? {} : { attendantId: guard.user.id }) }");
  });
});

describe("meta, premiação e ritmo", () => {
  // Novembro/2026: 30 dias, 25 dias úteis de segunda a sábado (5 domingos).
  it("conta dias úteis de segunda a sábado", () => {
    expect(businessDaysBetween("2026-11-01", "2026-11-30")).toBe(25);
    expect(businessDaysBetween("2026-11-30", "2026-11-30")).toBe(1);
    expect(businessDaysBetween("2026-11-29", "2026-11-29")).toBe(0);
  });

  it("calcula %, quanto falta, ritmo atual e média necessária por dia útil restante", () => {
    // Hoje 20/11 (sexta): 17 dias úteis decorridos, 9 restantes contando hoje.
    const progress = goalProgress({ salesTarget: 60, revenueTarget: 80_000, reward: null }, { validSales: 48, revenue: 61_000 }, "2026-11-20", { mode: "sale", value: 15 });
    expect(progress.salesPercent).toBe(80);
    expect(progress.percent).toBe(80);
    expect(progress.revenuePercent).toBeCloseTo(76.25);
    expect(progress.salesRemaining).toBe(12);
    expect(progress.revenueRemaining).toBe(19_000);
    expect(progress.businessDaysElapsed).toBe(17);
    expect(progress.businessDaysLeft).toBe(9);
    expect(progress.requiredSalesPerDay).toBeCloseTo(12 / 9);
    expect(progress.currentSalesPerDay).toBeCloseTo(48 / 17);
    expect(progress.reward).toBe(720);
    expect(progress.status).toBe("on_track");
    expect(remainingLabel(progress, money)).toBe("Faltam 12 vendas para bater a meta do mês");
  });

  it("premiação por % do faturamento, regra própria vence a geral; status abaixo do ritmo e meta batida", () => {
    expect(rewardFor({ mode: "percentage", value: 1.5 }, { validSales: 3, revenue: 10_000 })).toBe(150);
    const own = goalProgress({ salesTarget: null, revenueTarget: 50_000, reward: { mode: "percentage", value: 2 } }, { validSales: 4, revenue: 5_000 }, "2026-11-20", { mode: "sale", value: 15 });
    expect(own.reward).toBe(100);
    expect(own.status).toBe("behind");
    expect(remainingLabel(own, money)).toBe("Faltam R$ 45000.00 para bater a meta do mês");
    const done = goalProgress({ salesTarget: 10, revenueTarget: null, reward: null }, { validSales: 12, revenue: 9_000 }, "2026-11-20", { mode: "sale", value: 0 });
    expect(done.status).toBe("achieved");
    expect(done.salesRemaining).toBe(0);
    expect(goalProgress(null, { validSales: 3, revenue: 900 }, "2026-11-20", { mode: "sale", value: 10 })).toMatchObject({ status: "no_goal", percent: null, reward: 30 });
  });

  it("valida a meta enviada pelo gestor", () => {
    expect(parseGoalBody({ userId: "u1", month: "2026-11", salesTarget: 60, revenueTarget: 80000 })).toMatchObject({ ok: true, value: { salesTarget: 60, revenueTarget: 80000, rewardMode: null } });
    expect(parseGoalBody({ userId: "u1", month: "2026-11", salesTarget: 60, rewardMode: "percentage", rewardValue: 2 })).toMatchObject({ ok: true });
    expect(parseGoalBody({ userId: "u1", month: "2026-11" })).toMatchObject({ ok: false });
    expect(parseGoalBody({ userId: "u1", month: "2026-13", salesTarget: 1 })).toMatchObject({ ok: false });
    expect(parseGoalBody({ userId: "u1", month: "2026-11", salesTarget: 2.5 })).toMatchObject({ ok: false });
    expect(parseGoalBody({ userId: "u1", month: "2026-11", salesTarget: 5, rewardMode: "percentage", rewardValue: 150 })).toMatchObject({ ok: false });
    expect(parseGoalBody({ userId: "u1", month: "2026-11", salesTarget: 5, rewardMode: "sale" })).toMatchObject({ ok: false });
  });
});

describe("vendas confirmadas × em negociação × descartados", () => {
  const records = [
    // Conversa A: atendimento qualificado + venda validada (a linha da conversa não se repete).
    record("a", { conversationId: "A" }),
    record("a-sale", { conversationId: "A", saleKey: "s1", store: "18", saleDate: "2026-11-12", netAmount: 1200 }),
    // Conversa B: qualificada, sem compra → aguardando compra (follow-up).
    record("b", { conversationId: "B", targetStore: "10" }),
    // Conversa C: ainda em análise pela IA → em negociação.
    record("c", { conversationId: "C", aiStatus: "pending", aiQualified: null }),
    // Conversa D: interação superficial → descartado.
    record("d", { conversationId: "D", aiQualified: false }),
    // Conversa E: venda reprovada pelo gestor → descartado; venda F ainda sem veredito → em validação.
    record("e-sale", { conversationId: "E", saleKey: "s2", store: "4", manualDecision: false, netAmount: 500 }),
    record("f-sale", { conversationId: "F", saleKey: "s3", store: "4", aiStatus: "pending", aiQualified: null, netAmount: 300 }),
  ];

  it("separa cada registro na aba certa", () => {
    const byId = Object.fromEntries(categorizeRecords(records).map((item) => [item.record.id, item.category]));
    expect(byId).toEqual({ "a-sale": "confirmed", b: "negotiation", c: "negotiation", d: "discarded", "e-sale": "discarded", "f-sale": "validating" });
    expect(negotiationBreakdown(records)).toEqual({ total: 2, awaitingPurchase: 1, analyzing: 1 });
  });

  it("gráfico e ranking contam só vendas válidas", () => {
    expect(storeRanking(records)).toEqual([{ store: "18", sales: 1, revenue: 1200 }]);
    const evolution = dailyEvolution(records, "2026-11-10", "2026-11-12");
    expect(evolution.find((point) => point.day === "2026-11-12")).toMatchObject({ sales: 1, revenue: 1200 });
    expect(evolution.find((point) => point.day === "2026-11-10")!.attendances).toBe(4);
  });

  it("NPS: média, % de promotores e NPS", () => {
    expect(npsSummary([10, 9, 8, 5])).toEqual({ responses: 4, average: 8, promotersPercent: 50, nps: 25 });
    expect(npsSummary([])).toEqual({ responses: 0, average: null, promotersPercent: null, nps: null });
  });
});
