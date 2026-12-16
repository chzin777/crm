import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  followUp: { findMany: vi.fn(), count: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  user: { findMany: vi.fn() },
  chatConversation: { findMany: vi.fn() },
}));
const access = vi.hoisted(() => ({ requireChatActor: vi.fn(), findScopedConversation: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/chat/conversation", () => ({ addAudit: vi.fn() }));
vi.mock("@/lib/chat/access", () => ({
  ...access,
  scopeWhere: () => ({ scope: true }),
  chatError: (error: string, status: number) => Response.json({ error }, { status }),
}));

import { GET } from "@/app/api/chat/follow-ups/route";
import { PATCH } from "@/app/api/chat/follow-ups/[followUpId]/route";
import { activeNavHref } from "@/components/nav-items";
import { groupByDay, isDay, isOverdue, monthGrid, monthRange, shiftMonth } from "@/lib/chat/agenda";
import { moduleForPath } from "@/lib/permissions";

const actor = (viewAll: boolean) => ({ actor: { id: "eu", name: "Eu", isAdmin: false, capabilities: { "chat.viewAll": viewAll, "chat.assume": true }, queueIds: [], regionalQueueIds: [] } });
const list = (query: string) => GET(new Request(`http://crm/api/chat/follow-ups?${query}`));
const ownerOf = () => db.followUp.findMany.mock.calls[0][0].where.AND[0];

beforeEach(() => {
  vi.clearAllMocks();
  db.followUp.findMany.mockResolvedValue([]);
  db.followUp.count.mockResolvedValue(0);
  db.user.findMany.mockResolvedValue([]);
  db.chatConversation.findMany.mockResolvedValue([]);
});

describe("calendário da agenda", () => {
  it("monta semanas completas de domingo a sábado", () => {
    const grid = monthGrid("2026-12");
    expect(grid[0]).toBe("2026-11-29");
    expect(grid.at(-1)).toBe("2027-01-02");
    expect(grid.length % 7).toBe(0);
    expect(monthGrid("2026-02")).toHaveLength(28);
  });

  it("vira o ano e respeita o tamanho do mês", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(monthRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(isDay("2026-02-31")).toBe(false);
  });

  it("agrupa pelo dia de Brasília e marca atraso só em pendentes", () => {
    expect([...groupByDay([{ dueAt: "2026-12-19T01:00:00.000Z" }]).keys()]).toEqual(["2026-12-18"]);
    const now = Date.parse("2026-12-18T12:00:00Z");
    expect(isOverdue({ status: "PENDING", dueAt: "2026-12-18T11:00:00Z" }, now)).toBe(true);
    expect(isOverdue({ status: "COMPLETED", dueAt: "2026-12-18T11:00:00Z" }, now)).toBe(false);
  });

  it("usa a permissão do Atendimento e acende só a agenda no menu", () => {
    expect(moduleForPath("/chat/agenda")).toBe("chat");
    expect(activeNavHref("/chat/agenda")).toBe("/chat/agenda");
  });
});

describe("API da agenda", () => {
  it("atendente comum só vê a própria agenda, mesmo pedindo a de outro", async () => {
    access.requireChatActor.mockResolvedValue(actor(false));
    const body = await (await list("userId=outro")).json();
    expect(ownerOf()).toEqual({ userId: "eu" });
    expect(body.canSeeTeam).toBe(false);
    expect(db.user.findMany).not.toHaveBeenCalled();
  });

  it("supervisão vê a equipe dentro do escopo", async () => {
    access.requireChatActor.mockResolvedValue(actor(true));
    await list("userId=outro");
    expect(ownerOf()).toEqual({ AND: [{ userId: "outro" }, { OR: [{ userId: "eu" }, { conversation: { scope: true } }] }] });
  });

  it("período em dias de Brasília e recusa de data inválida", async () => {
    access.requireChatActor.mockResolvedValue(actor(false));
    await list("from=2026-12-18&to=2026-12-18");
    expect(db.followUp.findMany.mock.calls[0][0].where.AND[2]).toEqual({ dueAt: { gte: new Date("2026-12-18T03:00:00Z"), lt: new Date("2026-12-19T03:00:00Z") } });
    expect((await list("from=2026-12-18")).status).toBe(400);
    expect((await list("from=2026-02-31&to=2026-03-01")).status).toBe(400);
  });

  it("dono conclui o próprio retorno com a conversa transferida; os demais não", async () => {
    access.requireChatActor.mockResolvedValue(actor(false));
    access.findScopedConversation.mockResolvedValue(null);
    db.followUp.update.mockResolvedValue({ id: "f", dueAt: new Date(), note: "", status: "COMPLETED", completedAt: new Date(), userId: "eu", user: { name: "Eu" } });
    const patch = () => PATCH(new Request("http://crm", { method: "PATCH", body: JSON.stringify({ status: "COMPLETED" }) }), { params: Promise.resolve({ followUpId: "f" }) });
    db.followUp.findUnique.mockResolvedValue({ conversationId: "c", status: "PENDING", userId: "eu" });
    expect((await patch()).status).toBe(200);
    db.followUp.findUnique.mockResolvedValue({ conversationId: "c", status: "PENDING", userId: "outro" });
    expect((await patch()).status).toBe(404);
  });
});
