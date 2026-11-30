import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { categorizeRecords } from "@/lib/attendants/performance";
import { parseBulkReviewBody } from "@/lib/attendants/review-input";
import { attendanceReference, planAttendance, type PointsRule } from "@/lib/brasil-points/rules";

vi.mock("server-only", () => ({}));

type Row = { id: string; saleKey: string | null; manualDecision: boolean | null; attendantId: string | null; netAmount: number; store: string; customerName: string; orderNumber: string; reviewedById?: string | null; reviewNote?: string | null };
type Ledger = { id: string; userId: string; ruleId: string | null; points: number; referenceType: string; referenceId: string | null; eventKey: string; reason: string };

const db = vi.hoisted(() => ({
  manager: true,
  rows: [] as Row[],
  audit: [] as unknown[],
  ledger: [] as Ledger[],
  rules: [] as unknown[],
}));

vi.mock("@/lib/api-auth", () => ({ requireModule: async () => ({ user: { id: "gestor" } }) }));
vi.mock("@/lib/attendants/access", () => ({ canManageAttendanceAttributions: async () => db.manager }));
vi.mock("@/lib/prisma", () => {
  const inIds = (where: { id?: { in: string[] } }) => (row: Row) => !where.id || where.id.in.includes(row.id);
  const attribution = {
    findMany: async ({ where }: { where: { id?: { in: string[] }; saleKey?: unknown; manualDecision?: unknown } }) =>
      db.rows.filter(inIds(where)).filter((row) => (where.saleKey ? row.saleKey !== null : true)).filter((row) => (where.manualDecision ? row.manualDecision !== null : true)),
    updateMany: async ({ where, data }: { where: { id: { in: string[] } }; data: Partial<Row> }) => {
      const hit = db.rows.filter(inIds(where));
      for (const row of hit) Object.assign(row, data);
      return { count: hit.length };
    },
  };
  const ledger = {
    findMany: async ({ where }: { where: { referenceType: string; referenceId: { in: string[] } } }) =>
      db.ledger.filter((entry) => entry.referenceType === where.referenceType && entry.referenceId !== null && where.referenceId.in.includes(entry.referenceId)),
    findFirst: async ({ where }: { where: { referenceType: string; referenceId: string; eventKey: string } }) =>
      db.ledger.find((entry) => entry.referenceType === where.referenceType && entry.referenceId === where.referenceId && entry.eventKey === where.eventKey) ?? null,
    aggregate: async ({ where }: { where: { userId: string } }) => ({ _sum: { points: db.ledger.filter((entry) => entry.userId === where.userId).reduce((sum, entry) => sum + entry.points, 0) } }),
    create: async ({ data }: { data: Ledger }) => {
      const entry = { ...data, id: `l${db.ledger.length + 1}` };
      db.ledger.push(entry);
      return entry;
    },
  };
  const tx = {
    attendanceSaleAttribution: attribution,
    attendanceSaleAttributionAudit: { createMany: async ({ data }: { data: unknown[] }) => { db.audit.push(...data); return { count: data.length }; } },
    brasilPointsLedger: ledger,
    $queryRaw: async () => [{ locked: "" }],
  };
  return {
    prisma: {
      ...tx,
      brasilPointsRule: { findMany: async () => db.rules },
      $transaction: async (fn: (client: typeof tx) => unknown) => fn(tx),
    },
  };
});

import { POST } from "@/app/api/atendentes/attributions/bulk-review/route";

const call = (body: unknown) => POST(new Request("http://localhost/api/atendentes/attributions/bulk-review", { method: "POST", body: JSON.stringify(body) }));
const pointsOf = (userId: string) => db.ledger.filter((entry) => entry.userId === userId).reduce((sum, entry) => sum + entry.points, 0);

beforeEach(() => {
  db.manager = true;
  db.audit = [];
  db.ledger = [];
  db.rules = [{ id: "r1", title: "Venda do atendimento", type: "earn", triggerType: "automatic", eventKey: "attendance_approved", pointsAmount: 50, conditionsJson: {}, isActive: true, activeSince: new Date("2026-01-01T12:00:00Z") }];
  db.rows = [
    { id: "a1", saleKey: "s1", manualDecision: null, attendantId: "thamyres", netAmount: 1200, store: "10", customerName: "Cliente 1", orderNumber: "100" },
    { id: "a2", saleKey: "s2", manualDecision: null, attendantId: "thamyres", netAmount: 800, store: "10", customerName: "Cliente 2", orderNumber: "101" },
    { id: "c1", saleKey: null, manualDecision: null, attendantId: "thamyres", netAmount: 0, store: "10", customerName: "Conversa", orderNumber: "" },
  ];
});

describe("POST /api/atendentes/attributions/bulk-review", () => {
  it("bloqueia quem não é admin/gestor (403)", async () => {
    db.manager = false;
    const response = await call({ ids: ["a1"], approved: true });
    expect(response.status).toBe(403);
    expect(db.rows[0].manualDecision).toBeNull();
  });

  it("aprova em lote numa transação, grava trava manual, revisor e auditoria; ignora o que não é venda", async () => {
    const response = await call({ ids: ["a1", "a2", "c1"], approved: true, note: "conferido" });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.data).toMatchObject({ updated: 2, skipped: 1, approved: true });
    expect(db.rows.slice(0, 2).every((row) => row.manualDecision === true && row.reviewedById === "gestor" && row.reviewNote === "conferido")).toBe(true);
    expect(db.rows[2].manualDecision).toBeNull();
    expect(db.audit).toHaveLength(2);
  });

  it("credita Brasil Points uma única vez e estorna na reprovação", async () => {
    await call({ ids: ["a1", "a2"], approved: true });
    expect(pointsOf("thamyres")).toBe(100);
    await call({ ids: ["a1", "a2"], approved: true });
    expect(pointsOf("thamyres")).toBe(100);
    expect(db.ledger.every((entry) => entry.referenceId === attendanceReference(entry.referenceId!.split(":")[1]))).toBe(true);

    await call({ ids: ["a1"], approved: false, note: "cliente já era da loja" });
    expect(pointsOf("thamyres")).toBe(50);
    expect(db.ledger.at(-1)).toMatchObject({ points: -50, type: "penalty" });
    expect(db.ledger.at(-1)!.reason).toContain("Atendimento/venda reprovado na auditoria");
    await call({ ids: ["a1"], approved: false });
    expect(pointsOf("thamyres")).toBe(50);
  });

  it("sem regra ativa de atendimento aprovado, não lança pontos", async () => {
    db.rules = [];
    await call({ ids: ["a1"], approved: true });
    expect(db.ledger).toHaveLength(0);
  });

  it("valida o corpo", async () => {
    expect((await call({ ids: [], approved: true })).status).toBe(400);
    expect(parseBulkReviewBody({ ids: ["a"], approved: "sim" }).ok).toBe(false);
    expect(parseBulkReviewBody({ ids: ["a", "a"], approved: false })).toEqual({ ok: true, value: { ids: ["a"], approved: false, note: null } });
  });
});

describe("efeito na meta e premiação", () => {
  const base = { aiStatus: "completed", aiQualified: false, saleKey: "s", netAmount: 500 };
  it("aprovado manualmente conta na meta mesmo com IA reprovando; reprovado sai", () => {
    const records = [
      { ...base, id: "1", conversationId: "c1", manualDecision: true },
      { ...base, id: "2", conversationId: "c2", manualDecision: false, aiQualified: true },
    ];
    const categorized = categorizeRecords(records as never) as unknown as { record: { id: string }; category: string }[];
    const byId = Object.fromEntries(categorized.map((row) => [row.record.id, row.category]));
    expect(byId["1"]).toBe("confirmed");
    expect(byId["2"]).toBe("discarded");
  });

  it("re-aprovar depois de estornar volta a creditar (sequência nova no extrato)", () => {
    const rule: PointsRule = { id: "r", title: "Atendimento", type: "earn", triggerType: "automatic", eventKey: "attendance_approved", pointsAmount: 10, conditions: { pointsPerAmount: 100 }, isActive: true, activeSince: new Date("2026-01-01T12:00:00Z") };
    const review = { id: "x", userId: "u", approved: true, netAmount: 350, store: "1", label: "teste" };
    const [plan] = planAttendance([review], [rule], () => ({ points: 0, entries: 2 }), "2026-11-30");
    expect(plan).toMatchObject({ points: 30, eventKey: "rule:r#2", referenceId: "attendance_sale:x" });
  });
});

describe("trava manual contra a IA e o re-sync do VMSet", () => {
  const service = readFileSync("lib/attendants/service.ts", "utf8");
  it("o worker da IA só atualiza vendas sem decisão manual", () => {
    const updates = service.match(/updateMany\(\{\s*where: \{ conversationId: claimed\.conversationId[^}]*\}/g) ?? [];
    expect(updates).toHaveLength(2);
    for (const update of updates) expect(update).toContain("manualDecision: null");
  });
  it("o re-sync do VMSet pula vendas já revisadas", () => {
    expect(service).toContain("if (existing?.manualDecision !== null && existing?.manualDecision !== undefined) continue;");
  });
});
