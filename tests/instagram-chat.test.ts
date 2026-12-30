import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  process.env.BETTER_AUTH_SECRET = "segredo-de-teste-com-mais-de-32-caracteres";
  return {
  chatMessage: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), findMany: vi.fn() },
  chatConversation: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  chatQueue: { findFirst: vi.fn(), findMany: vi.fn() }, chatSettings: { findUnique: vi.fn() },
  contact: { upsert: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() }, instagramAccount: { findUnique: vi.fn(), updateMany: vi.fn() },
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/api-auth", () => ({ getUserAccess: vi.fn(), requireApiSession: vi.fn() }));
vi.mock("@/lib/chat/post-close", () => ({ absorbPostCloseCourtesy: vi.fn().mockResolvedValue(false) }));
const { applyEvents } = await import("@/lib/instagram/server");
const { openKeyOf } = await import("@/lib/chat/conversation");
const { scopeWhere } = await import("@/lib/chat/access");
const { normalizePhone } = await import("@/lib/meta-whatsapp");
const { signMediaLink, verifyMediaToken } = await import("@/lib/instagram/media-link");

const event = { kind: "message" as const, id: "m1", threadId: "123456789012345", inbound: true, text: "oi", attachments: [], at: new Date() };

describe("directs no atendimento", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.chatQueue.findFirst.mockResolvedValue({ id: "fila" });
    db.chatQueue.findMany.mockResolvedValue([]);
    db.contact.upsert.mockResolvedValue({ id: "c1" });
    db.chatMessage.updateMany.mockResolvedValue({ count: 1 });
    db.chatConversation.create.mockImplementation(({ data }: { data: object }) => Promise.resolve({ id: "v1", ...data }));
  });

  it("direct novo abre conversa do Instagram na fila, sem menu", async () => {
    db.chatSettings.findUnique.mockResolvedValue({ menu: { enabled: true, options: [{ id: "a", label: "Vendas" }] } });
    await applyEvents([event]);
    expect(db.chatConversation.create.mock.calls[0][0].data).toMatchObject({ channel: "instagram", phone: "ig:123456789012345", openKey: "ig:123456789012345", status: "waiting", queueId: "fila", contactId: "c1" });
    expect(db.chatMessage.create.mock.calls[0][0].data).toMatchObject({ author: "customer", text: "oi", externalId: "m1" });
  });

  it("direct novo de quem já é cliente do CRM cai no cadastro dele", async () => {
    db.chatSettings.findUnique.mockResolvedValue(null);
    db.contact.findFirst.mockResolvedValue({ id: "cliente" });
    await applyEvents([event]);
    expect(db.contact.upsert).not.toHaveBeenCalled();
    expect(db.contact.update).toHaveBeenCalledWith({ where: { id: "cliente" }, data: { instagramId: "123456789012345" } });
    expect(db.chatConversation.create.mock.calls[0][0].data).toMatchObject({ channel: "instagram", contactId: "cliente" });
  });

  it("aviso repetido não grava de novo", async () => {
    db.chatMessage.findUnique.mockResolvedValue({ id: "x" });
    await applyEvents([event]);
    expect(db.chatMessage.create).not.toHaveBeenCalled();
  });

  it("eco do que o CRM está enviando casa com a mensagem, sem duplicar", async () => {
    db.chatMessage.findFirst.mockResolvedValue({ id: "enviando" });
    await applyEvents([{ ...event, inbound: false }]);
    expect(db.chatMessage.updateMany).toHaveBeenCalledWith({ where: { id: "enviando", externalId: null }, data: { externalId: "m1", delivery: "sent" } });
    expect(db.chatMessage.create).not.toHaveBeenCalled();
  });

  it("mensagem apagada pelo cliente perde o conteúdo", async () => {
    db.chatMessage.findMany.mockResolvedValue([{ id: "x", attachment: null }]);
    await applyEvents([{ kind: "deleted", id: "m1" }]);
    expect(db.chatMessage.update.mock.calls[0][0].data.text).toBe("Mensagem apagada pelo cliente");
  });
});

describe("canais separados", () => {
  const actor = { id: "u", name: "U", isAdmin: true, capabilities: {} as never, queueIds: [], regionalQueueIds: [], stores: [] };

  it("conversa do Instagram nunca vira número de WhatsApp nem trava a do WhatsApp", () => {
    expect(() => normalizePhone("ig:5562999998888")).toThrow("Instagram");
    expect(openKeyOf({ contactId: "c1", phone: "ig:1" })).toBe("ig:1");
    expect(openKeyOf({ contactId: "c1", phone: "5562999998888" })).toBe("c1");
  });

  it("quem só tem a tela Instagram não enxerga conversas do WhatsApp", () => {
    expect(scopeWhere({ ...actor, channels: ["instagram"] })).toEqual({ AND: [{ channel: { in: ["instagram"] } }, {}] });
    expect(scopeWhere({ ...actor, channels: ["whatsapp", "instagram"] })).toEqual({});
  });

  it("link de anexo só abre com assinatura, no prazo e para arquivo do atendimento", () => {
    const token = (key: string) => signMediaLink({ key, mime: "image/png" }, 1000).split("/").pop()!;
    expect(verifyMediaToken(token("chat/a.png"), 2000)).toEqual({ key: "chat/a.png", mime: "image/png" });
    expect(verifyMediaToken(token("chat/a.png"), 1000 + 3_600_001)).toBeNull();
    expect(verifyMediaToken(token("backup/a.sql"), 2000)).toBeNull();
    expect(verifyMediaToken(`${token("chat/a.png")}x`, 2000)).toBeNull();
    expect(verifyMediaToken("lixo", 2000)).toBeNull();
  });
});
