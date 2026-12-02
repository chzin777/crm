import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

const sentAt = new Date("2026-12-02T13:00:00Z");
const job = {
  id: "j1", userId: "dono", userName: "Ana", stageName: "Aniversariantes do dia · 02/12", status: "completed", total: 5, sent: 4, failed: 1,
  items: [], text: "", template: { name: "aniversario", language: "pt_BR", params: [], category: "MARKETING" }, attachments: [], createdAt: "2026-12-02T13:00:00Z",
};

vi.mock("server-only", () => ({}));
vi.mock("@/lib/cache", () => ({ cached: async (_key: string, _ttl: number, load: () => unknown) => load() }));
vi.mock("@/lib/meta-pricing", () => ({ getMetaPricing: async () => ({}), priceFor: () => 0.5 }));
vi.mock("@/lib/meta-whatsapp", () => ({ listTemplates: async () => [{ name: "aniversario", language: "pt_BR", body: "Feliz aniversário, {{1}}!", headerImageUrl: null }] }));
vi.mock("@/lib/bulk-dispatch", () => ({
  bulkCampaignId: (id: string) => `bulk:${id}`,
  listBulkJobs: async () => [job],
  getBulkJob: async (id: string) => (id === "j1" ? job : null),
  toView: () => ({ templateName: "aniversario", templateCategory: "MARKETING", pending: 0 }),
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
    },
    chatMessage: {
      findMany: async () => [
        { text: "", transcription: null, attachment: null, metaMedia: null, createdAt: new Date("2026-12-01T10:00:00Z"), conversationId: "old", conversation: { contactId: "c1" } },
        { text: "Obrigado pelo carinho!", transcription: null, attachment: null, metaMedia: null, createdAt: new Date("2026-12-02T13:05:00Z"), conversationId: "conv1", conversation: { contactId: "c1" } },
        { text: "", transcription: null, attachment: { url: "x" }, metaMedia: null, createdAt: new Date("2026-12-02T14:00:00Z"), conversationId: "conv2", conversation: { contactId: "c2" } },
      ],
    },
  },
}));

import { birthdayDispatchDetail } from "@/lib/birthdays-db";
import { firstReplies } from "@/lib/campaign-replies";

describe("detalhe do disparo de aniversário (modal igual ao de /campanhas)", () => {
  it("resumo do funil, custo do lote e conteúdo do modelo", async () => {
    const detail = await birthdayDispatchDetail("j1");
    expect(detail!.dispatch).toMatchObject({ delivered: 3, read: 2, replied: 1, failed: 1, cost: { estimated: 2.5, real: 1.5 } });
    expect(detail!.content).toMatchObject({ text: "Feliz aniversário, {{1}}!", templateName: "aniversario", templateLanguage: "pt_BR" });
  });

  it("só abre lotes de aniversário", async () => {
    expect(await birthdayDispatchDetail("outro")).toBeNull();
  });

  it("resposta do cliente: primeira mensagem depois do envio (mídia sem texto indicada)", async () => {
    const replies = await firstReplies([
      { contactId: "c1", sentAt, repliedAt: sentAt },
      { contactId: "c2", sentAt, repliedAt: sentAt },
      { contactId: "c3", sentAt, repliedAt: null },
    ]);
    expect(replies.get("c1")).toEqual({ text: "Obrigado pelo carinho!", conversationId: "conv1" });
    expect(replies.get("c2")?.text).toBe("[mídia enviada]");
    expect(replies.has("c3")).toBe(false);
  });

  it("mesma estrutura do modal de campanha: layout, funil, destinatários e custos compartilhados", () => {
    const history = readFileSync("components/birthdays/BirthdayDispatchHistory.tsx", "utf8");
    const dialog = readFileSync("components/birthdays/BirthdayDispatchDialog.tsx", "utf8");
    const campaigns = readFileSync("app/campanhas/campaigns-view.tsx", "utf8");
    expect(history).toContain("<BirthdayDispatchDialog dispatchId={details}");
    for (const part of ["<CampaignDetailsLayout", "<CampaignFunnelCards", "<CampaignRecipientsLog", "<CampaignMetricsPanel", 'size="2xl"']) {
      expect(dialog).toContain(part);
      expect(campaigns).toContain(part);
    }
    expect(dialog).toContain("campaignId={`bulk:${dispatch.id}`}");
  });
});
