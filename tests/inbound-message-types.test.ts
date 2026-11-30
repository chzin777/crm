import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { rows, conversations, notify } = vi.hoisted(() => ({
  rows: new Map<string, { id: string; conversationId: string; author: string; authorName: string | null; text: string; externalId: string; replyTo?: unknown }>(),
  conversations: [{ id: "conv-1", phone: "5562998123344" }],
  notify: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/chat/events", () => ({ notifyChatChange: notify }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    chatMessage: {
      findUnique: async ({ where }: { where: { externalId: string } }) => [...rows.values()].find((row) => row.externalId === where.externalId) ?? null,
      create: async ({ data }: { data: { conversationId: string; author: string; text: string; externalId: string; replyTo?: unknown } }) => {
        if ([...rows.values()].some((row) => row.externalId === data.externalId)) throw Object.assign(new Error("dup"), { code: "P2002" });
        const row = { id: `m${rows.size + 1}`, authorName: null, ...data };
        rows.set(row.id, row);
        return { id: row.id };
      },
    },
    chatConversation: {
      findFirst: async ({ where }: { where: { phone: { in: string[] } } }) => conversations.find((item) => where.phone.in.includes(item.phone)) ?? null,
    },
  },
}));

import {
  collapseUnsupportedRuns, describeUnsupported, displayInboundText, isUnsupportedText, LEGACY_UNSUPPORTED_TEXT, reactionText, readContent, type MetaInboundMessage,
} from "@/lib/chat/inbound-content";
import { recordInbound, recordReaction } from "@/lib/chat/inbound";

const msg = (patch: Partial<MetaInboundMessage>): MetaInboundMessage => ({ id: "wamid.X", from: "5562998123344", timestamp: "1764525600", ...patch });

describe("tipos de mensagem da Meta no chat", () => {
  it("button: texto do botão (ou payload)", () => {
    expect(readContent(msg({ type: "button", button: { text: "Quero falar com a loja", payload: "LOJA" } })).text).toBe("Quero falar com a loja");
    expect(readContent(msg({ type: "button", button: { payload: "SIM" } })).text).toBe("SIM");
  });

  it("interactive: button_reply, list_reply e formulário (nfm_reply)", () => {
    expect(readContent(msg({ type: "interactive", interactive: { type: "button_reply", button_reply: { id: "a", title: "Ver horários" } } })).text).toBe("Ver horários");
    expect(readContent(msg({ type: "interactive", interactive: { type: "list_reply", list_reply: { id: "b", title: "Loja Centro" } } })).text).toBe("Loja Centro");
    expect(readContent(msg({ type: "interactive", interactive: { type: "nfm_reply", nfm_reply: { name: "flow", body: "Sent", response_json: "{}" } } })).text).toBe("Sent");
    expect(readContent(msg({ type: "interactive", interactive: { type: "nfm_reply", nfm_reply: { name: "cadastro" } } })).text).toBe("Formulário enviado (cadastro)");
  });

  it("sticker: vira mídia para baixar pelo id da Meta (sem id, só o rótulo Figurinha)", () => {
    expect(readContent(msg({ type: "sticker", sticker: { id: "st1", mime_type: "image/webp" } })).media).toMatchObject({ id: "st1", kind: "sticker" });
    expect(readContent(msg({ type: "sticker", sticker: {} })).media).toBeNull();
  });

  it("contacts: nome e telefone do contato compartilhado", () => {
    const content = readContent(msg({ type: "contacts", contacts: [{ name: { formatted_name: "Maria Souza" }, phones: [{ phone: "+55 62 99812-3344" }] }] }));
    expect(content.text).toContain("Maria Souza");
    expect(content.text).toContain("+55 62 99812-3344");
  });

  it("location: endereço e link do Google Maps", () => {
    const content = readContent(msg({ type: "location", location: { latitude: -16.68, longitude: -49.25, name: "Óticas Brasil", address: "Av. Goiás" } }));
    expect(content.text).toContain("Óticas Brasil - Av. Goiás");
    expect(content.text).toContain("https://maps.google.com/?q=-16.68,-49.25");
  });

  it("unsupported: texto curto e discreto, com o código da Meta quando vem (nunca parágrafo)", () => {
    const text = readContent(msg({ type: "unsupported", errors: [{ code: 131051, title: "Message type unknown", error_data: { details: "Message type is currently not supported." } }] })).text;
    expect(text).toBe("Mensagem não suportada pelo WhatsApp (Meta 131051: Message type unknown)");
    expect(readContent(msg({ type: "unsupported" })).text).toBe("Mensagem não suportada pelo WhatsApp");
    expect(describeUnsupported([{ code: 131051, title: "x".repeat(300) }]).length).toBeLessThan(120);
    expect(text).not.toContain("[Mensagem do tipo");
  });

  it("registros antigos (técnico ou parágrafo longo) viram a forma curta", () => {
    expect(displayInboundText(LEGACY_UNSUPPORTED_TEXT)).toBe("Mensagem não suportada pelo WhatsApp");
    const long = "Mensagem não suportada pelo WhatsApp: Cliente enviou algo que o WhatsApp Business API não entrega (enquete, visualização única, chamada, evento, figurinha animada/avatar ou mídia não suportada). Peça para enviar de outra forma. (Meta 131051: Message type unknown · Message type is currently not supported.)";
    expect(displayInboundText(long)).toBe("Mensagem não suportada pelo WhatsApp (Meta 131051: Message type unknown)");
    expect(displayInboundText(long.replace(/ \(Meta[^()]*\)$/, ""))).toBe("Mensagem não suportada pelo WhatsApp");
    expect(displayInboundText("Oi, tudo bem?")).toBe("Oi, tudo bem?");
    expect(isUnsupportedText(LEGACY_UNSUPPORTED_TEXT) && isUnsupportedText(long) && !isUnsupportedText("Oi")).toBe(true);
  });

  it("order: pedido do catálogo compacto", () => {
    const text = readContent(msg({ type: "order", order: { catalog_id: "c", text: "Pode entregar?", product_items: [{ product_retailer_id: "RB4165", quantity: 2, item_price: 175, currency: "BRL" }, { product_retailer_id: "X", quantity: "1", item_price: "0" }] } })).text;
    expect(text).toMatch(/^Pedido do catálogo · 3 itens · R\$\s350,00\nPode entregar\?$/);
  });

  it("timeline: rajada de 'não suportada' vira uma linha ×N, compacta e com a explicação só no tooltip", () => {
    const at = (time: string) => `2026-11-30T${time}.000Z`;
    const timeline = [
      { id: "a", author: "agent", text: "Oi", createdAt: at("18:20:00") },
      ...["18:21:57", "18:22:03", "18:22:12", "18:22:20", "18:22:21", "18:22:27"].map((time, index) => ({ id: `u${index}`, author: "customer", text: LEGACY_UNSUPPORTED_TEXT, createdAt: at(time) })),
      { id: "t", author: "customer", text: "Mandei foto", createdAt: at("18:23:00") },
      { id: "u9", author: "customer", text: "Mensagem não suportada pelo WhatsApp", createdAt: at("18:24:00") },
    ];
    const runs = collapseUnsupportedRuns(timeline);
    expect(runs.counts.get("u0")).toBe(6);
    expect([...runs.hidden]).toEqual(["u1", "u2", "u3", "u4", "u5"]);
    expect(runs.counts.has("u9")).toBe(false);
    expect(runs.hidden.has("u9")).toBe(false);
    const list = readFileSync("components/chat/MessageList.tsx", "utf8");
    expect(list).toContain("collapseUnsupportedRuns(timeline)");
    expect(list).toContain("title={UNSUPPORTED_HINT}");
    expect(list).toContain('className="min-w-0 truncate">{displayInboundText(message.text)}');
  });

  it("reaction: texto da reação e remoção", () => {
    expect(reactionText("❤️", "Seu óculos ficou pronto!")).toBe('Reagiu com ❤️ à mensagem: "Seu óculos ficou pronto!"');
    expect(reactionText("", null)).toBe("Removeu a reação");
    expect(reactionText("👍")).toBe("Reagiu com 👍");
  });
});

describe("gravação de reações e idempotência por wamid", () => {
  beforeEach(() => {
    rows.clear();
    notify.mockClear();
    rows.set("orig", { id: "orig", conversationId: "conv-1", author: "agent", authorName: "Ana", text: "Seu óculos ficou pronto!", externalId: "wamid.ORIG" });
  });

  it("reação entra na conversa da mensagem reagida, citando a original", async () => {
    const saved = await recordReaction(msg({ id: "wamid.R1", type: "reaction", reaction: { message_id: "wamid.ORIG", emoji: "❤️" } }));
    expect(saved).toMatchObject({ conversationId: "conv-1" });
    const row = [...rows.values()].find((item) => item.externalId === "wamid.R1")!;
    expect(row).toMatchObject({ author: "customer", text: 'Reagiu com ❤️ à mensagem: "Seu óculos ficou pronto!"' });
    expect(row.replyTo).toMatchObject({ author: "Ana", messageId: "orig" });
    // Payload bruto guardado para diagnóstico.
    expect((row as { metaRaw?: unknown }).metaRaw).toMatchObject({ type: "reaction", reaction: { emoji: "❤️" } });
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("original não encontrada: vai para a última conversa do telefone com o indicador legível", async () => {
    await recordReaction(msg({ id: "wamid.R2", type: "reaction", reaction: { message_id: "wamid.SUMIU", emoji: "😂" } }));
    expect([...rows.values()].find((item) => item.externalId === "wamid.R2")?.text).toBe("Reagiu com 😂");
  });

  it("mesmo wamid reenviado pela Meta não duplica (reação e mensagem comum)", async () => {
    const reaction = msg({ id: "wamid.R3", type: "reaction", reaction: { message_id: "wamid.ORIG", emoji: "👍" } });
    await recordReaction(reaction);
    expect(await recordReaction(reaction)).toBeNull();
    expect([...rows.values()].filter((item) => item.externalId === "wamid.R3")).toHaveLength(1);
    // Mensagem do cliente já gravada (mesmo wamid): recordInbound devolve null antes de qualquer outro passo.
    rows.set("u1", { id: "u1", conversationId: "conv-1", author: "customer", authorName: null, text: "x", externalId: "wamid.U1" });
    expect(await recordInbound(msg({ id: "wamid.U1", type: "unsupported", errors: [{ code: 131051 }] }), "Lorismar")).toBeNull();
  });

  it("webhook trata reação antes do filtro de protocolo e registra o motivo do unsupported", () => {
    const route = readFileSync("app/api/whatsapp/webhook/route.ts", "utf8");
    expect(route.indexOf('msg.type === "reaction"')).toBeLessThan(route.indexOf("if (!isCustomerMessage(msg.type))"));
    expect(route).toContain("recordReaction(msg)");
    expect(route).toContain("mensagem unsupported de");
  });
});
