import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { session, access, holder } = vi.hoisted(() => ({
  session: { current: { id: "gestor", name: "Gestora", email: "g@x" } as { id: string; name: string; email: string } | null },
  access: new Map<string, { isAdmin: boolean; modules: Record<string, boolean>; permissions: Record<string, boolean> }>(),
  holder: {} as { db: ReturnType<typeof import("./helpers/memory-network-goals").memoryNetworkGoalDb>; storeSums: Record<string, number> },
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api-auth", () => ({
  requireModule: async () => (session.current ? { user: session.current } : { response: Response.json({ error: "Não autenticado." }, { status: 401 }) }),
  requirePermission: async (key: string) => {
    if (!session.current) return { response: Response.json({ error: "Não autenticado." }, { status: 401 }) };
    return access.get(session.current.id)?.permissions[key] ? { user: session.current } : { response: Response.json({ error: "Sem permissão para esta ação." }, { status: 403 }) };
  },
  getUserAccess: async (id: string) => access.get(id) ?? null,
}));
vi.mock("@/lib/sales-live/live-db", () => ({ broadcastGoal: vi.fn() }));
vi.mock("@/lib/br-time", () => ({ brDay: () => "2026-11-30" }));
vi.mock("@/lib/sales-goals/network-db", async () => {
  const { memoryNetworkGoalDb } = await import("./helpers/memory-network-goals");
  holder.db = memoryNetworkGoalDb();
  holder.storeSums = {};
  return {
    networkGoalDb: holder.db,
    networkRealized: async () => ({ amount: 150_000, orders: 300 }),
    storeGoalsSum: async (_month: string, stores: string[] = []) => (stores.length ? stores.reduce((sum, code) => sum + (holder.storeSums[code] ?? 0), 0) : Object.values(holder.storeSums).reduce((a, b) => a + b, 0)),
  };
});

import {
  DEFAULT_END, DEFAULT_START, parseNetworkGoalInput, quickEditTarget, resolveLiveGoal, resolveNetworkGoal, saveNetworkGoal, type NetworkGoal,
} from "@/lib/sales-goals/network";
import { GET as metasGet, POST as metasPost } from "@/app/api/vendas/metas/geral/route";
import { DELETE as metasDelete, PUT as metasPut } from "@/app/api/vendas/metas/geral/[id]/route";
import { GET as liveGet, PUT as livePut } from "@/app/api/vendas/ao-vivo/meta/route";
import { resolvePermissions } from "@/lib/permissions";

const json = (method: string, body: unknown) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
type LiveBody = { data: { goal: { amount: number; source: string; label: string; id: string | null; periodType: string | null } | null; canEdit: boolean } };
const live = async (query: string) => (await (await liveGet(new Request(`http://x/api/vendas/ao-vivo/meta?${query}`))).json()) as LiveBody;
const metas = async (month = "2026-11") => (await (await metasGet(new Request(`http://x/api/vendas/metas/geral?month=${month}`))).json()) as { data: { goals: (NetworkGoal & { label: string; realized: number; percent: number })[]; storesSum: number; canEdit: boolean } };

const goal = (patch: Partial<NetworkGoal>): NetworkGoal => ({
  id: "x", scope: "global", storeId: null, sellerId: null, periodType: "month", startDate: "2026-11-01", endDate: "2026-11-30",
  amount: 1000, ordersTarget: null, ticketTarget: null, updatedBy: null, updatedAt: "", ...patch,
});

beforeEach(() => {
  holder.db.clear();
  holder.storeSums = {};
  session.current = { id: "gestor", name: "Gestora", email: "g@x" };
  access.clear();
  access.set("gestor", { isAdmin: false, modules: { metas: true, vendas: true }, permissions: { "metas.geral": true, "vendas.metaEditar": true } });
  access.set("vendedor", { isAdmin: false, modules: { metas: true, vendas: true }, permissions: { "metas.geral": false, "vendas.metaEditar": false } });
});

describe("Meta Geral (scope global) — criação, edição e listagem", () => {
  it("normaliza os períodos (dia, mês, período, diária padrão) e valida valor/pedidos/ticket", () => {
    expect(parseNetworkGoalInput({ periodType: "month", month: "2026-02", amount: 500000 })).toMatchObject({ ok: true, value: { startDate: "2026-02-01", endDate: "2026-02-28" } });
    expect(parseNetworkGoalInput({ periodType: "day", date: "2026-11-30", amount: "35000.456" })).toMatchObject({ ok: true, value: { startDate: "2026-11-30", endDate: "2026-11-30", amount: 35000.46 } });
    expect(parseNetworkGoalInput({ periodType: "range", startDate: "2026-11-01", endDate: "2026-11-15", amount: 1, ordersTarget: 120.4, ticketTarget: 899.999 }))
      .toMatchObject({ ok: true, value: { ordersTarget: 120, ticketTarget: 900 } });
    expect(parseNetworkGoalInput({ periodType: "daily_default", amount: 350000 })).toMatchObject({ ok: true, value: { startDate: DEFAULT_START, endDate: DEFAULT_END } });
    expect(parseNetworkGoalInput({ periodType: "range", startDate: "2026-11-15", endDate: "2026-11-01", amount: 1 })).toMatchObject({ ok: false });
    expect(parseNetworkGoalInput({ periodType: "day", date: "2026-02-30", amount: 1 })).toMatchObject({ ok: false });
    expect(parseNetworkGoalInput({ periodType: "month", month: "2026-11", amount: 0 })).toMatchObject({ ok: false });
    expect(parseNetworkGoalInput({ periodType: "month", month: "2026-11", amount: 10, ordersTarget: -3 })).toMatchObject({ ok: false });
  });

  it("cria, lista, edita e exclui pela API, sempre sem loja nem vendedor", async () => {
    const created = await metasPost(new Request("http://x", json("POST", { periodType: "month", month: "2026-11", amount: 4_500_000, ordersTarget: 9000 })));
    expect(created.status).toBe(201);
    const { data: saved } = (await created.json()) as { data: NetworkGoal };
    expect(saved).toMatchObject({ scope: "global", storeId: null, sellerId: null, periodType: "month", startDate: "2026-11-01", endDate: "2026-11-30", amount: 4_500_000, updatedBy: "Gestora" });

    const listed = await metas();
    expect(listed.data.canEdit).toBe(true);
    expect(listed.data.goals).toHaveLength(1);
    expect(listed.data.goals[0]).toMatchObject({ label: "11/2026", realized: 150_000, percent: 3.3 });

    expect((await metasPut(new Request("http://x", json("PUT", { periodType: "month", month: "2026-11", amount: 5_000_000 })), { params: Promise.resolve({ id: saved.id }) })).status).toBe(200);
    expect([...holder.db.rows.values()]).toEqual([expect.objectContaining({ id: saved.id, amount: 5_000_000, storeId: null, sellerId: null })]);

    expect((await metasDelete(new Request("http://x"), { params: Promise.resolve({ id: saved.id }) })).status).toBe(200);
    expect(holder.db.rows.size).toBe(0);
    expect((await metasDelete(new Request("http://x"), { params: Promise.resolve({ id: saved.id }) })).status).toBe(404);
  });

  it("upsert seguro: mesmo período não duplica; período sobreposto é recusado", async () => {
    await saveNetworkGoal(holder.db, { periodType: "month", month: "2026-11", amount: 100 }, "a");
    await saveNetworkGoal(holder.db, { periodType: "month", month: "2026-11", amount: 200 }, "b");
    expect(holder.db.rows.size).toBe(1);
    expect([...holder.db.rows.values()][0]).toMatchObject({ amount: 200, updatedBy: "b" });
    await saveNetworkGoal(holder.db, { periodType: "range", startDate: "2026-11-01", endDate: "2026-11-15", amount: 300 }, "a");
    await expect(saveNetworkGoal(holder.db, { periodType: "range", startDate: "2026-11-10", endDate: "2026-11-20", amount: 300 }, "a")).rejects.toMatchObject({ status: 409 });
    // Meta do dia e meta do mês convivem (a do dia tem prioridade no dia).
    await saveNetworkGoal(holder.db, { periodType: "day", date: "2026-11-30", amount: 40 }, "a");
    expect(holder.db.rows.size).toBe(3);
    // Editar uma meta para o período de outra do mesmo tipo é conflito.
    const day = [...holder.db.rows.values()].find((row) => row.periodType === "day")!;
    await saveNetworkGoal(holder.db, { periodType: "day", date: "2026-11-29", amount: 41 }, "a");
    await expect(saveNetworkGoal(holder.db, { periodType: "day", date: "2026-11-29", amount: 42 }, "a", day.id)).rejects.toMatchObject({ status: 409 });
  });

  it("criar/editar/excluir exige a ação Definir Meta Geral (metas.geral); ver não", async () => {
    session.current = { id: "vendedor", name: "V", email: "v@x" };
    expect((await metasPost(new Request("http://x", json("POST", { periodType: "month", month: "2026-11", amount: 1 })))).status).toBe(403);
    expect((await metas()).data.canEdit).toBe(false);
    expect(resolvePermissions("user", { metas: true })["metas.geral"]).toBe(true);
    expect(resolvePermissions("user", { metas: true, "metas.geral": false })["metas.geral"]).toBe(false);
    expect(resolvePermissions("user", { vendas: true })["metas.geral"]).toBe(false);
  });
});

describe("prioridade no /vendas/ao-vivo: visão da rede x lojas filtradas", () => {
  const goals = [
    goal({ id: "mes", amount: 4_000_000 }),
    goal({ id: "dia", periodType: "day", startDate: "2026-11-30", endDate: "2026-11-30", amount: 180_000 }),
    goal({ id: "padrao", periodType: "daily_default", startDate: DEFAULT_START, endDate: DEFAULT_END, amount: 150_000 }),
    goal({ id: "quinzena", periodType: "range", startDate: "2026-11-01", endDate: "2026-11-15", amount: 2_000_000 }),
  ];

  it("Hoje: meta do dia > Meta Diária Padrão; Este mês: meta do mês; período exato: período personalizado", () => {
    expect(resolveNetworkGoal(goals, "today", { from: "2026-11-30", to: "2026-11-30" })?.id).toBe("dia");
    expect(resolveNetworkGoal(goals, "today", { from: "2026-11-29", to: "2026-11-29" })?.id).toBe("padrao");
    expect(resolveNetworkGoal(goals, "month", { from: "2026-11-01", to: "2026-11-30" })?.id).toBe("mes");
    expect(resolveNetworkGoal(goals, "month", { from: "2026-11-01", to: "2026-11-18" })?.id).toBe("mes");
    expect(resolveNetworkGoal(goals, "custom", { from: "2026-11-01", to: "2026-11-15" })?.id).toBe("quinzena");
    expect(resolveNetworkGoal(goals, "week", { from: "2026-11-23", to: "2026-11-29" })).toBeNull();
  });

  it("visão da rede usa a Meta Geral; sem ela, a soma das lojas; com loja filtrada, nunca a Meta Geral", () => {
    const range = { from: "2026-11-01", to: "2026-11-30" };
    expect(resolveLiveGoal({ goals, preset: "month", range, storesFiltered: false, storeGoalsSum: 3_100_000 })).toMatchObject({ amount: 4_000_000, source: "global" });
    expect(resolveLiveGoal({ goals: [], preset: "month", range, storesFiltered: false, storeGoalsSum: 3_100_000 })).toMatchObject({ amount: 3_100_000, source: "stores" });
    expect(resolveLiveGoal({ goals, preset: "month", range, storesFiltered: true, storeGoalsSum: 420_000 })).toMatchObject({ amount: 420_000, source: "stores", label: "Lojas filtradas" });
    expect(resolveLiveGoal({ goals, preset: "today", range: { from: "2026-11-30", to: "2026-11-30" }, storesFiltered: true, storeGoalsSum: 0 })).toBeNull();
  });

  it("API do /vendas/ao-vivo aplica a hierarquia com as lojas da URL", async () => {
    holder.storeSums = { "13": 300_000, "5": 200_000 };
    expect((await live("preset=month&from=2026-11-01&to=2026-11-30")).data.goal).toMatchObject({ amount: 500_000, source: "stores" });
    await saveNetworkGoal(holder.db, { periodType: "month", month: "2026-11", amount: 4_000_000 }, "Gestora");
    expect((await live("preset=month&from=2026-11-01&to=2026-11-30")).data.goal).toMatchObject({ amount: 4_000_000, source: "global", label: "11/2026" });
    expect((await live("preset=month&from=2026-11-01&to=2026-11-30&stores=13")).data.goal).toMatchObject({ amount: 300_000, source: "stores" });
  });
});

describe("sincronização /vendas/metas <-> /vendas/ao-vivo", () => {
  it("lápis do /vendas/ao-vivo em Hoje grava a Meta Diária Padrão, que aparece em /vendas/metas", async () => {
    expect((await livePut(new Request("http://x", json("PUT", { amount: 90_000, preset: "today" })))).status).toBe(200);
    const listed = await metas();
    expect(listed.data.goals).toEqual([expect.objectContaining({ periodType: "daily_default", amount: 90_000, label: "Meta diária padrão" })]);
    expect((await live("preset=today")).data.goal).toMatchObject({ amount: 90_000, source: "global", periodType: "daily_default" });
  });

  it("meta do dia criada em /vendas/metas vira a meta do card; o lápis edita essa mesma meta (sem criar outra)", async () => {
    await metasPost(new Request("http://x", json("POST", { periodType: "daily_default", amount: 150_000 })));
    await metasPost(new Request("http://x", json("POST", { periodType: "day", date: "2026-11-30", amount: 200_000 })));
    expect((await live("preset=today")).data.goal).toMatchObject({ amount: 200_000, periodType: "day" });
    await livePut(new Request("http://x", json("PUT", { amount: 210_000, preset: "today" })));
    const rows = [...holder.db.rows.values()];
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.periodType === "day")?.amount).toBe(210_000);
    expect(rows.find((row) => row.periodType === "daily_default")?.amount).toBe(150_000);
    // Remover pelo lápis apaga a meta do dia; volta a valer a diária padrão.
    await livePut(new Request("http://x", json("PUT", { amount: null, preset: "today" })));
    expect((await live("preset=today")).data.goal).toMatchObject({ amount: 150_000, periodType: "daily_default" });
  });

  it("lápis em Este mês cria/edita a meta do mês inteiro", async () => {
    await livePut(new Request("http://x", json("PUT", { amount: 3_000_000, preset: "month", from: "2026-11-01", to: "2026-11-30" })));
    expect((await metas()).data.goals[0]).toMatchObject({ periodType: "month", startDate: "2026-11-01", endDate: "2026-11-30", amount: 3_000_000 });
    expect(quickEditTarget("custom", { from: "2026-11-01", to: "2026-11-10" }, null)).toMatchObject({ periodType: "range", startDate: "2026-11-01", endDate: "2026-11-10" });
  });

  it("SQL aditivo com escopo global sem loja/vendedor e migra a Meta do Dia antiga", () => {
    const sql = readFileSync("prisma/network-goals.sql", "utf8");
    expect(sql).toContain(`CHECK (scope <> 'global' OR ("storeId" IS NULL AND "sellerId" IS NULL))`);
    expect(sql).toContain(`ON network_goals (scope, "periodType", "startDate", "endDate")`);
    expect(sql).toContain("sales-live:goal:all");
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\b|DELETE FROM/i);
    const page = readFileSync("app/vendas/metas/page.tsx", "utf8");
    expect(page).toContain('{ value: "geral", label: "Meta Geral (Rede)" }');
    expect(page).toContain("<NetworkGoalPanel");
  });
});
