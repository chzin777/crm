import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/minio", () => ({ readFile: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { applyMetaFailures, type BulkJob } from "@/lib/bulk-dispatch";

// Incidente de 02/12: mensagem livre de aniversário aceita pela Meta (wamid) e recusada logo depois pelo
// webhook (131047, fora da janela de 24 h); o lote seguia mostrando "enviado".
const job = (): BulkJob => ({
  id: "job-1",
  userId: "u",
  stageName: "Aniversariantes do dia · 02/12",
  status: "completed",
  total: 3,
  sent: 2,
  failed: 1,
  items: [
    { contactId: "a", nome: "Ana", telefone: "62999990001", status: "SENT" },
    { contactId: "b", nome: "Bia", telefone: "62999990002", status: "SENT" },
    { contactId: "c", nome: "Caio", telefone: "62999990003", status: "FAILED", error: "131026: Message Undeliverable." },
  ],
  text: "Feliz aniversário",
  template: null,
  attachments: [],
  createdAt: "2026-12-02T12:21:44.266Z",
});

describe("falhas da Meta informadas depois do envio (webhook)", () => {
  it("corrige o item enviado para falha com o motivo e ajusta os totais, sem contar duas vezes", () => {
    const current = job();
    const failures = [
      { campaignId: "bulk:job-1", contactId: "a", phone: "5562999990001", failureReason: "131047: Message failed to send because more than 24 hours have passed" },
      { campaignId: "bulk:job-1", contactId: "c", phone: "5562999990003", failureReason: "131026: Message Undeliverable." },
    ];
    expect(applyMetaFailures(current, failures)).toBe(true);
    expect(current.items.map((item) => item.status)).toEqual(["FAILED", "SENT", "FAILED"]);
    expect(current.items[0].error).toContain("131047");
    expect({ sent: current.sent, failed: current.failed }).toEqual({ sent: 1, failed: 2 });
    // Reaplicar (laço de envio e webhook gravando o mesmo lote) não altera de novo.
    expect(applyMetaFailures(current, failures)).toBe(false);
    expect({ sent: current.sent, failed: current.failed }).toEqual({ sent: 1, failed: 2 });
  });

  it("acha o item pelo telefone quando a mensagem não tem contato", () => {
    const current = job();
    expect(applyMetaFailures(current, [{ campaignId: "bulk:job-1", contactId: null, phone: "62999990002", failureReason: null }])).toBe(true);
    expect(current.items[1]).toMatchObject({ status: "FAILED", error: "Falha informada pela Meta" });
  });
});
