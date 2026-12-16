import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ windowOpen: true, blocked: false, sent: [] as string[] }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    chatMessage: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "m1", ...data })),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "m1", ...data })),
    },
    chatConversation: { update: vi.fn(async () => ({})) },
  },
}));
vi.mock("@/lib/chat/conversation", () => ({ isBlocked: vi.fn(async () => state.blocked), addAudit: vi.fn(), addSystemMessage: vi.fn(), isWindowOpen: vi.fn(() => state.windowOpen) }));
vi.mock("@/lib/minio", () => ({ readFile: vi.fn(), uploadFile: vi.fn() }));
vi.mock("@/lib/chat/audio", () => ({ convertToOggOpus: vi.fn() }));
vi.mock("@/lib/chat/operator-presence", () => ({ readOperatorSettings: vi.fn(async () => ({ signMessagesWithName: false })) }));
vi.mock("@/lib/ai/product-image", () => ({ deliverImageOrText: vi.fn(), downloadImage: vi.fn() }));
vi.mock("@/lib/meta-whatsapp", async () => ({
  ...(await vi.importActual<typeof import("@/lib/meta-whatsapp")>("@/lib/meta-whatsapp")),
  listTemplates: vi.fn(async () => [{ name: "retomada", language: "pt_BR", status: "APPROVED", body: "Olá" }]),
  sendTemplate: vi.fn(async () => { state.sent.push("modelo"); return { messages: [{ id: "w1" }] }; }),
  sendText: vi.fn(async () => { state.sent.push("texto"); return { messages: [{ id: "w2" }] }; }),
}));

import { sendAgentMessage } from "@/lib/chat/outbound";

const actor = { id: "u1", name: "Ana" } as Parameters<typeof sendAgentMessage>[0];
const closed = { id: "c1", contactId: "k1", phone: "5562984341780", assigneeId: null, closedAt: new Date(), lastInboundAt: null } as unknown as Parameters<typeof sendAgentMessage>[1];
const reopen = vi.fn(async () => ({ ...closed, closedAt: null, assigneeId: "u1" }));
const template = { name: "retomada", language: "pt_BR", params: [] };

describe("responder conversa encerrada", () => {
  beforeEach(() => { state.windowOpen = true; state.blocked = false; state.sent = []; reopen.mockClear(); });

  it("modelo reabre e envia mesmo com a janela de 24h fechada", async () => {
    state.windowOpen = false;
    await sendAgentMessage(actor, closed, { text: "", internal: false, template, reopen });
    expect(reopen).toHaveBeenCalledTimes(1);
    expect(state.sent).toEqual(["modelo"]);
  });

  it("envio recusado não reabre a conversa", async () => {
    state.windowOpen = false;
    await expect(sendAgentMessage(actor, closed, { text: "oi", internal: false, reopen })).rejects.toMatchObject({ code: "window_closed" });
    state.blocked = true;
    await expect(sendAgentMessage(actor, closed, { text: "", internal: false, template, reopen })).rejects.toMatchObject({ code: "blocked" });
    expect(reopen).not.toHaveBeenCalled();
  });

  it("sem permissão para reabrir, ou em envio agendado, continua recusando", async () => {
    await expect(sendAgentMessage(actor, closed, { text: "oi", internal: false })).rejects.toMatchObject({ code: "closed" });
    expect(state.sent).toEqual([]);
  });

  it("nota interna não reabre", async () => {
    await sendAgentMessage(actor, closed, { text: "nota", internal: true, reopen });
    expect(reopen).not.toHaveBeenCalled();
  });
});
