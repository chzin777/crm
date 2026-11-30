import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

type Agent = { userId: string; presenceStatus: string; paused: boolean; awayAuto: boolean; lastActivityAt: Date | null; lastSeenAt: Date | null };
const db = vi.hoisted(() => ({ agents: [] as Agent[], settings: {} as Record<string, unknown> }));
const notify = vi.hoisted(() => vi.fn());

const matches = (agent: Agent, where: Record<string, unknown>): boolean =>
  Object.entries(where).every(([key, value]) => {
    if (key === "OR") return (value as Record<string, unknown>[]).some((item) => matches(agent, item));
    const field = agent[key as keyof Agent];
    if (value && typeof value === "object" && !(value instanceof Date) && "lt" in value) return field instanceof Date && field < (value as { lt: Date }).lt;
    if (value instanceof Date) return field instanceof Date && field.getTime() === value.getTime();
    return field === value;
  });

vi.mock("@/lib/chat/events", () => ({ notifyChatChange: notify }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    crmWorkspaceData: { findUnique: vi.fn(async () => ({ value: db.settings })) },
    chatAgent: {
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => db.agents.filter((agent) => matches(agent, where)).map((agent) => ({ ...agent }))),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Partial<Agent> }) => {
        const hit = db.agents.filter((agent) => matches(agent, where));
        hit.forEach((agent) => Object.assign(agent, data));
        return { count: hit.length };
      }),
      upsert: vi.fn(async ({ where, update }: { where: { userId: string }; update: Partial<Agent> }) => {
        const agent = db.agents.find((item) => item.userId === where.userId)!;
        Object.assign(agent, update);
        return { presenceStatus: agent.presenceStatus, awayAuto: agent.awayAuto };
      }),
    },
  },
}));

import { autoOfflineInactive, setPresence, touchActivity } from "@/lib/chat/operator-presence";

const NOW = new Date("2026-11-30T15:00:00Z");
const secondsAgo = (seconds: number) => new Date(NOW.getTime() - seconds * 1000);
const agent = (userId: string, fields: Partial<Agent>): Agent => ({ userId, presenceStatus: "ONLINE", paused: false, awayAuto: false, lastActivityAt: secondsAgo(5), lastSeenAt: secondsAgo(5), ...fields });
const find = (userId: string) => db.agents.find((item) => item.userId === userId);

describe("worker de presença (Offline por inatividade)", () => {
  beforeEach(() => {
    notify.mockClear();
    db.settings = { operatorInactivitySeconds: 120 };
    db.agents = [
      agent("inativo", { lastActivityAt: secondsAgo(121) }),
      agent("ativo", { lastActivityAt: secondsAgo(30) }),
      agent("manual-ausente", { presenceStatus: "AWAY", paused: true, lastActivityAt: secondsAgo(3600) }),
    ];
  });

  it("marca Offline quem passou do limite configurado, tira do rodízio e avisa as telas", async () => {
    expect(await autoOfflineInactive(NOW)).toBe(1);
    expect(find("inativo")).toMatchObject({ presenceStatus: "OFFLINE", paused: true, awayAuto: true });
    expect(find("ativo")).toMatchObject({ presenceStatus: "ONLINE", paused: false });
    expect(find("manual-ausente")).toMatchObject({ presenceStatus: "AWAY", awayAuto: false });
    expect(notify).toHaveBeenCalled();
  });

  it("respeita o limite em horas e a configuração desligada (0)", async () => {
    db.settings = { operatorInactivitySeconds: 7200 };
    expect(await autoOfflineInactive(NOW)).toBe(0);
    db.settings = { operatorInactivitySeconds: 0 };
    find("ativo")!.lastActivityAt = secondsAgo(99_999);
    expect(await autoOfflineInactive(NOW)).toBe(0);
  });

  it("ao voltar a navegar (sem trava manual) volta a Online e ao rodízio", async () => {
    await autoOfflineInactive(NOW);
    expect(await touchActivity("inativo", NOW)).toEqual({ status: "ONLINE", awayAuto: false });
    expect(find("inativo")).toMatchObject({ presenceStatus: "ONLINE", paused: false, awayAuto: false });
  });

  it("Offline escolhido manualmente continua Offline mesmo navegando", async () => {
    await setPresence("ativo", "OFFLINE");
    expect(await touchActivity("ativo", NOW)).toEqual({ status: "OFFLINE", awayAuto: false });
    expect(find("ativo")).toMatchObject({ presenceStatus: "OFFLINE", paused: true, awayAuto: false });
  });
});
