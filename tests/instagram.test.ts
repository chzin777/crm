import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { byteLength, eventDate, parseConversation, parseInsights, parseMediaComments, parseRegions, parseWebhook, playableVideoUrl } from "@/lib/instagram/payload";
import { resolveAccess } from "@/lib/permissions";

const db = vi.hoisted(() => ({
  instagramAccount: { findUnique: vi.fn() }, instagramThread: { findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
  instagramMessage: { upsert: vi.fn() }, instagramComment: { findUnique: vi.fn(), update: vi.fn() },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
const { privateReplyComment, replyComment, sendDirectText, directProblem, validWebhookSignature } = await import("@/lib/instagram/server");

const me = { id: "u1", name: "Eu" };
const account = { igUserId: "IG", username: "loja" };
const webhook = (entry: object) => ({ object: "instagram", entry: [{ id: "IG", time: 1_790_000_000, ...entry }] });

describe("leitura do webhook", () => {
  it("direct recebido e eco da loja caem na conversa do cliente", () => {
    const events = parseWebhook(webhook({ messaging: [
      { sender: { id: "C" }, recipient: { id: "IG" }, timestamp: 1_790_000_000_000, message: { mid: "m1", text: "oi" } },
      { sender: { id: "IG" }, recipient: { id: "C" }, timestamp: 1_790_000_000_001, message: { mid: "m2", text: "olá", is_echo: true } },
      { sender: { id: "C" }, recipient: { id: "IG" }, message: { mid: "m1", is_deleted: true } },
      { sender: { id: "C" }, recipient: { id: "IG" }, read: { mid: "m2" } },
    ] }), account);
    expect(events).toMatchObject([{ id: "m1", threadId: "C", inbound: true }, { id: "m2", threadId: "C", inbound: false }, { kind: "deleted", id: "m1" }]);
  });

  it("comentário aceita comment_id ou id e reconhece o da própria loja", () => {
    const change = (value: object) => ({ field: "comments", value: { media: { id: "P" }, ...value } });
    const events = parseWebhook(webhook({ changes: [change({ comment_id: "c1", text: "quanto?", from: { id: "C", username: "ana" } }), change({ id: "c2", parent_id: "c1", text: "chamamos", from: { id: "IG", username: "loja" } })] }), account);
    expect(events).toMatchObject([{ id: "c1", own: false, mediaId: "P", username: "ana" }, { id: "c2", own: true, parentId: "c1" }]);
  });

  it("ignora outra conta e outro objeto", () => {
    expect(parseWebhook({ object: "instagram", entry: [{ id: "OUTRA", messaging: [{ sender: { id: "C" }, message: { mid: "x" } }] }] }, account)).toEqual([]);
    expect(parseWebhook({ object: "page", entry: [] }, account)).toEqual([]);
    expect(parseWebhook(null, account)).toEqual([]);
  });

  it("entende data em segundos, milissegundos e no formato da Meta", () => {
    expect(eventDate(1_790_000_000).getTime()).toBe(1_790_000_000_000);
    expect(eventDate(1_790_000_000_000).getTime()).toBe(1_790_000_000_000);
    expect(eventDate("2026-12-20T12:00:00+0000").toISOString()).toBe("2026-12-20T12:00:00.000Z");
  });
});

describe("leitura da consulta", () => {
  it("resposta da loja vem depois dos comentários de clientes", () => {
    const events = parseMediaComments("P", [{ id: "a", username: "ana", replies: { data: [{ id: "b", username: "loja", text: "oi" }] } }, { id: "c", username: "bia" }], account);
    expect(events.map((event) => event.id)).toEqual(["a", "c", "b"]);
    expect(events[2]).toMatchObject({ own: true, parentId: "a" });
  });

  it("conversa sai em ordem, com anexos e o lado certo", () => {
    const events = parseConversation({
      participants: { data: [{ id: "IG", username: "loja" }, { id: "C", username: "ana" }] },
      messages: { data: [
        { id: "2", created_time: "2026-12-20T12:01:00+0000", message: "olá", from: { id: "IG" } },
        { id: "1", created_time: "2026-12-20T12:00:00+0000", from: { id: "C" }, attachments: { data: [{ image_data: { url: "https://x/y.jpg" } }] } },
      ] },
    }, account);
    expect(events).toMatchObject([{ id: "1", inbound: true, threadId: "C", attachments: [{ type: "image", url: "https://x/y.jpg" }] }, { id: "2", inbound: false }]);
  });
});

describe("segurança e regras de envio", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("META_APP_SECRET", "segredo");
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("só aceita corpo assinado com a chave do app", () => {
    const sign = (key: string) => `sha256=${createHmac("sha256", key).update("{}").digest("hex")}`;
    expect(validWebhookSignature("{}", sign("segredo"))).toBe(true);
    expect(validWebhookSignature("{}", sign("outra"))).toBe(false);
    expect(validWebhookSignature("{}", null)).toBe(false);
    vi.stubEnv("META_APP_SECRET", "");
    expect(validWebhookSignature("{}", sign(""))).toBe(false);
  });

  it("comentário oculto, direct repetido, prazo de 7 dias e texto longo são barrados antes da Meta", async () => {
    const comment = { id: "c", createdAt: new Date(), hidden: false, privateReplyText: null, parentId: null, username: "ana" };
    db.instagramComment.findUnique.mockResolvedValue({ ...comment, hidden: true });
    await expect(replyComment("c", "oi", "Eu")).rejects.toThrow("oculto");
    db.instagramComment.findUnique.mockResolvedValue({ ...comment, privateReplyText: "já foi" });
    await expect(privateReplyComment("c", "oi", me)).rejects.toThrow("já recebeu");
    db.instagramComment.findUnique.mockResolvedValue({ ...comment, createdAt: new Date(Date.now() - 8 * 86_400_000) });
    await expect(privateReplyComment("c", "oi", me)).rejects.toThrow("7 dias");
    expect(byteLength("ã".repeat(501))).toBe(1002);
    expect(() => sendDirectText("ig:C", "ã".repeat(501))).toThrow("longa demais");
    expect(directProblem("ã".repeat(501))).toContain("longa demais");
    expect(directProblem("", { kind: "document", mime: "application/zip", size: 10 })).toContain("só aceita");
    expect(directProblem("oi", { kind: "document", mime: "application/pdf", size: 10 })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("tela liberada só para supervisão do atendimento e marketing até marcar no cargo", () => {
    expect(resolveAccess("user", { chat: true }).instagram).toBe(false);
    expect(resolveAccess("user", { chat: true, "chat.viewAll": true }).instagram).toBe(true);
    expect(resolveAccess("user", { "chat.viewAll": true, instagram: false }).instagram).toBe(false);
  });
});

describe("números da Meta", () => {
  it("lê as métricas e não transforma ausência em zero", () => {
    expect(parseInsights([{ name: "views", values: [{ value: 120 }] }, { name: "reach", total_value: { value: 80 } }, { name: "saved" }])).toEqual({ views: 120, reach: 80 });
    expect(parseInsights(undefined)).toEqual({});
  });
  it("vídeo sai no endereço que o navegador abre, com a mesma assinatura", () => {
    expect(playableVideoUrl("https://instagram.fgyn22-1.fna.fbcdn.net/o1/v/a.mp4?oh=x%3D%3D&oe=1")).toBe("https://video.xx.fbcdn.net/o1/v/a.mp4?oh=x%3D%3D&oe=1");
    expect(playableVideoUrl("https://scontent.cdninstagram.com/a.mp4")).toBe("https://scontent.cdninstagram.com/a.mp4");
    expect(playableVideoUrl(null)).toBeNull();
  });
  it("soma os seguidores das cidades por estado", () => {
    const row = (name: string, value: number) => ({ dimension_values: [name], value });
    const { cities, states } = parseRegions([{ name: "follower_demographics", total_value: { breakdowns: [{ results: [row("Anápolis, Goiás", 5), row("Palmas, Tocantins", 8), row("Goiânia, Goiás", 20)] }] } }]);
    expect(cities[0]).toEqual({ name: "Goiânia, Goiás", value: 20 });
    expect(states).toEqual([{ name: "Goiás", value: 25 }, { name: "Tocantins", value: 8 }]);
  });
});
