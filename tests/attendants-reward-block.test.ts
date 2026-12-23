import { beforeEach, describe, expect, it, vi } from "vitest";
import { teamComparison } from "@/lib/attendants/board";
import { goalFormErrors, parseGoalBody } from "@/lib/attendants/goal-input";
import { equivalentPercent, rewardFor, toNextReward, type RewardRule } from "@/lib/attendants/reward";

const db = vi.hoisted(() => ({ kv: new Map<string, unknown>(), setting: { attributionWindowDays: 7, commissionMode: "sale", commissionValue: 5 } as Record<string, unknown>, goal: null as Record<string, unknown> | null }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api-auth", () => ({ requireModule: async () => ({ user: { id: "gestor" } }) }));
vi.mock("@/lib/attendants/access", () => ({ canConfigureAttendance: async () => true, attendanceAccess: async () => ({ viewAll: true, configure: true }) }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: (work: Promise<unknown>[]) => Promise.all(work),
    user: { findUnique: async () => ({ id: "ana" }), findMany: async () => [{ id: "ana", name: "Ana" }] },
    crmWorkspaceData: {
      findUnique: async ({ where }: { where: { key: string } }) => (db.kv.has(where.key) ? { value: db.kv.get(where.key) } : null),
      findMany: async ({ where }: { where: { key: { startsWith: string } } }) => [...db.kv].filter(([key]) => key.startsWith(where.key.startsWith)).map(([key, value]) => ({ key, value })),
      upsert: async ({ where, update }: { where: { key: string }; update: { value: unknown } }) => { db.kv.set(where.key, update.value); },
      deleteMany: async ({ where }: { where: { key: string } }) => { db.kv.delete(where.key); },
    },
    attendanceSaleSetting: { upsert: async () => db.setting, update: async ({ data }: { data: Record<string, unknown> }) => Object.assign(db.setting, data) },
    attendantGoal: { upsert: async ({ create }: { create: Record<string, unknown> }) => (db.goal = create), findMany: async () => (db.goal ? [db.goal] : []) },
    attendanceSaleAttribution: { findMany: async () => [{ attendantId: "ana", conversationId: "c1", saleKey: "v1", aiStatus: "completed", aiQualified: true, manualDecision: null, netAmount: 29_999.99 }] },
  },
}));

const rule: RewardRule = { mode: "block", value: 50, step: 10_000 };
const pay = (revenue: number) => rewardFor(rule, { validSales: 9, revenue });
const month = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()).slice(0, 7);
const send = (method: string, body: unknown) => new Request("http://x/api", { method, body: JSON.stringify(body) });

beforeEach(() => { db.kv.clear(); db.goal = null; Object.assign(db.setting, { commissionMode: "sale", commissionValue: 5 }); });

describe("premiação: a cada R$ 10.000 vendidos, R$ 50", () => {
  it("só bloco completo paga", () => {
    expect([0, 9_999.99, 10_000, 29_999.99, 30_000, 100_000, -500].map(pay)).toEqual([0, 0, 50, 100, 150, 500, 0]);
    expect(toNextReward(rule, 27_500)).toBe(2_500);
    expect(toNextReward(rule, 30_000)).toBe(10_000);
    expect(equivalentPercent({ value: 50, step: 10_000 })).toBe(0.5);
  });

  it("valida o bloco e o prêmio", () => {
    const body = { userId: "ana", month, revenueTarget: 80_000, rewardMode: "block", rewardValue: 50 };
    expect(parseGoalBody({ ...body, rewardStep: 10_000 })).toMatchObject({ ok: true, value: { rewardMode: "block", rewardStep: 10_000 } });
    expect(parseGoalBody(body)).toMatchObject({ ok: false });
    expect(parseGoalBody({ ...body, rewardStep: 0 })).toMatchObject({ ok: false });
    expect(goalFormErrors({ userId: "ana", sales: "", revenue: "80.000", customReward: true, mode: "block", value: "50", step: "10.000" })).toEqual({});
    expect(goalFormErrors({ userId: "ana", sales: "", revenue: "80.000", customReward: true, mode: "block", value: "50", step: "" }).step).toBeTruthy();
  });

  it("ranking usa a soma do mês mesmo com o filtro em um dia", () => {
    const sale = (id: string, netAmount: number) => ({ id, conversationId: id, saleKey: id, attendantId: "ana", attendanceAt: "2026-12-10T12:00:00Z", saleDate: null, store: "1", targetStore: null, aiStatus: "completed", aiQualified: true, manualDecision: null, netAmount });
    const today = sale("a", 4_000);
    const [row] = teamComparison({ members: [{ id: "ana", name: "Ana" }], records: [today], monthRecords: [today, sale("b", 17_000)], goals: new Map(), fallback: rule, today: "2026-12-23" } as never);
    expect(row).toMatchObject({ revenue: 4_000, reward: 100, rewardMonthly: true });
  });

  it("regra geral: salva, lê de volta e volta para % sem deixar o bloco valendo", async () => {
    const { PATCH } = await import("@/app/api/atendentes/settings/route");
    const saved = await (await PATCH(send("PATCH", { commissionMode: "block", commissionValue: 50, commissionStep: 10_000 }))).json();
    expect(saved.settings).toMatchObject({ commissionMode: "block", commissionValue: 50, commissionStep: 10_000 });
    expect(db.setting).toMatchObject({ commissionMode: "percentage", commissionValue: 0.5 });
    const { GET } = await import("@/app/api/atendentes/goals/route");
    const list = await (await GET(new Request(`http://x/api?month=${month}`))).json();
    expect(list.data.attendants[0]).toMatchObject({ rewardMode: null, reward: 100 });
    const back = await (await PATCH(send("PATCH", { commissionMode: "percentage", commissionValue: 1 }))).json();
    expect(back.settings).toMatchObject({ commissionMode: "percentage", commissionValue: 1, commissionStep: null });
    expect((await PATCH(send("PATCH", { commissionMode: "block", commissionValue: 50 }))).status).toBe(400);
  });

  it("meta individual: a regra própria por bloco vence a geral", async () => {
    const { GET, PUT } = await import("@/app/api/atendentes/goals/route");
    expect((await PUT(send("PUT", { userId: "ana", month, revenueTarget: 80_000, rewardMode: "block", rewardValue: 70, rewardStep: 10_000 }))).status).toBe(200);
    expect(db.goal).toMatchObject({ rewardMode: "percentage", rewardValue: 0.7 });
    const read = async () => (await (await GET(new Request(`http://x/api?month=${month}`))).json()).data.attendants[0];
    expect(await read()).toMatchObject({ rewardMode: "block", rewardValue: 70, rewardStep: 10_000, reward: 140 });
    await PUT(send("PUT", { userId: "ana", month, revenueTarget: 80_000 }));
    expect(await read()).toMatchObject({ rewardMode: null, rewardStep: null, reward: 5 });
  });
});
