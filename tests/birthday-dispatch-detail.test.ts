import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

const sentAt = new Date("2026-12-02T13:00:00Z");
const job = {
  id: "j1", userId: "dono", userName: "Ana", stageName: "Aniversariantes do dia · 02/12", status: "completed", total: 5, sent: 4, failed: 1,
  items: [
    { contactId: "c1", nome: "Respondeu", telefone: "5511999990001", status: "SENT" },
    { contactId: "c2", nome: "Leu", telefone: "5511999990002", status: "SENT" },
    { contactId: "c3", nome: "Entregue", telefone: "5511999990003", status: "SENT" },
    { contactId: "c4", nome: "Meta recusou", telefone: "5511999990004", status: "SENT" },
    { contactId: "c5", nome: "Falhou", telefone: "5511999990005", status: "FAILED", error: "Número inválido" },
  ],
  text: "", template: { name: "parabens", language: "pt_BR", params: [], category: "MARKETING" }, attachments: [], createdAt: "2026-12-02T13:00:00Z",
};
const message = (contactId: string, status: string, extra: Record<string, unknown> = {}) => ({
  contactId, phone: "", status, sentAt, deliveredAt: null, readAt: null, repliedAt: null, failureReason: null, createdAt: sentAt, ...extra,
});
const messages = [
  message("c1", "replied", { deliveredAt: sentAt, readAt: sentAt, repliedAt: new Date("2026-12-02T13:05:00Z") }),
  message("c2", "read", { deliveredAt: sentAt, readAt: sentAt }),
  message("c3", "delivered", { deliveredAt: sentAt }),
  message("c4", "failed", { failureReason: "131047 fora da janela" }),
];

vi.mock("server-only", () => ({}));
vi.mock("@/lib/cache", () => ({ cached: async (_key: string, _ttl: number, load: () => unknown) => load() }));
vi.mock("@/lib/meta-pricing", () => ({ getMetaPricing: async () => ({}), priceFor: () => 0.5 }));
vi.mock("@/lib/bulk-dispatch", () => ({
  bulkCampaignId: (id: string) => `bulk:${id}`,
  listBulkJobs: async () => [job],
  getBulkJob: async (id: string) => (id === "j1" ? job : null),
  toView: () => ({ templateName: "parabens", templateCategory: "MARKETING", pending: 0 }),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    campaignMessage: {
      groupBy: async () => [
        { campaignId: "bulk:j1", status: "replied", _count: { _all: 1 } },
        { campaignId: "bulk:j1", status: "read", _count: { _all: 1 } },
        { campaignId: "bulk:j1", status: "delivered", _count: { _all: 1 } },
        { campaignId: "bulk:j1", status: "failed", _count: { _all: 1 } },
      ],
      findMany: async () => messages,
    },
    chatMessage: {
      findMany: async () => [
        { text: "", transcription: null, attachment: null, metaMedia: null, createdAt: new Date("2026-12-01T10:00:00Z"), conversationId: "old", conversation: { contactId: "c1" } },
        { text: "Obrigado pelo carinho!", transcription: null, attachment: null, metaMedia: null, createdAt: new Date("2026-12-02T13:05:00Z"), conversationId: "conv1", conversation: { contactId: "c1" } },
      ],
    },
    chatConversation: { findMany: async () => [{ id: "conv3", contactId: "c3", updatedAt: sentAt }] },
  },
}));

import { birthdayDispatchDetail } from "@/lib/birthdays-db";

describe("detalhe do disparo de aniversário", () => {
  it("status individual mais avançado, falha da Meta, resposta e custo do lote", async () => {
    const detail = await birthdayDispatchDetail("j1");
    expect(detail).not.toBeNull();
    const byName = Object.fromEntries(detail!.recipients.map((person) => [person.name, person]));
    expect(byName.Respondeu).toMatchObject({ status: "replied", reply: "Obrigado pelo carinho!", conversationId: "conv1" });
    expect(byName.Leu.status).toBe("read");
    expect(byName.Entregue).toMatchObject({ status: "delivered", conversationId: "conv3" });
    expect(byName["Meta recusou"]).toMatchObject({ status: "failed", error: "131047 fora da janela" });
    expect(byName.Falhou).toMatchObject({ status: "failed", error: "Número inválido" });
    expect(detail!.dispatch).toMatchObject({ delivered: 3, read: 2, replied: 1, failed: 1, cost: { estimated: 2.5, real: 1.5 } });
  });

  it("só abre lotes de aniversário", async () => {
    expect(await birthdayDispatchDetail("outro")).toBeNull();
  });

  it("aba Disparos: linha inteira abre o modal com pessoas, filtros e busca", () => {
    const history = readFileSync("components/birthdays/BirthdayDispatchHistory.tsx", "utf8");
    const dialog = readFileSync("components/birthdays/BirthdayDispatchDialog.tsx", "utf8");
    expect(history).toContain("<BirthdayDispatchDialog dispatchId={details}");
    expect(history).toContain('<tr key={item.id} onClick={() => setDetails(item.id)}');
    expect(dialog).toContain("<EntityDialog");
    expect(dialog).toContain('aria-label="Buscar pessoas do disparo"');
    expect(dialog).toContain("<CampaignMetricsPanel");
  });
});
