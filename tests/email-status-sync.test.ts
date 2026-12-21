import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ sends: [] as { id: string; resendId: string; status: string; sentAt: Date; email: string; deliveredAt?: Date; openedAt?: Date | null }[] }));
const api = vi.hoisted(() => ({ list: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/monitoring/error-reporter", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    emailSend: {
      findMany: async () => db.sends.filter((item) => ["sent", "delivered", "opened"].includes(item.status)),
      findUnique: async ({ where }: { where: { resendId: string } }) => db.sends.find((item) => item.resendId === where.resendId) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: object }) => Object.assign(db.sends.find((item) => item.id === where.id)!, data),
      updateMany: async ({ where, data }: { where: { id: string }; data: object }) => Object.assign(db.sends.find((item) => item.id === where.id)!, data),
    },
  },
}));
vi.mock("resend", () => ({
  Resend: class {
    domains = { list: async () => ({ data: { data: [{ id: "d", name: "loja.com.br" }] } }), get: async () => ({ data: { open_tracking: false, click_tracking: true } }) };
    emails = { list: api.list };
  },
}));

import { emailTracking, syncResendStatuses } from "@/lib/email-marketing/server";

const sentAt = new Date("2026-12-20T12:00:00Z");
const send = (id: string, status = "sent") => ({ id, resendId: `r${id}`, status, sentAt, email: `${id}@x.com`, openedAt: null });
const row = (id: string, last_event: string) => ({ id: `r${id}`, last_event, created_at: sentAt.toISOString() });

describe("situação dos e-mails buscada no Resend", () => {
  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "re_teste");
    vi.stubEnv("RESEND_FROM", "Loja <no-reply@loja.com.br>");
    vi.useFakeTimers({ toFake: ["setTimeout"], shouldAdvanceTime: true, advanceTimeDelta: 1000 });
  });

  it("percorre as páginas, marca entregue, aberto e devolvido, e respeita o intervalo", async () => {
    db.sends = [send("1"), send("2"), send("3"), send("4", "opened")];
    api.list
      .mockResolvedValueOnce({ data: { has_more: true, data: [row("1", "delivered"), row("2", "bounced"), { ...row("x", "delivered"), id: "senha" }] } })
      .mockResolvedValueOnce({ data: { has_more: true, data: [row("3", "opened"), row("4", "delivered")] } });
    const now = sentAt.getTime() + 3_600_000;
    await syncResendStatuses(now);
    expect(db.sends.map((item) => item.status)).toEqual(["delivered", "bounced", "opened", "opened"]);
    expect(api.list).toHaveBeenNthCalledWith(2, { limit: 100, after: "senha" });
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(emailTracking()).toEqual({ open: false, click: true });
    expect(await syncResendStatuses(now + 60_000)).toBe(0);
    expect(api.list).toHaveBeenCalledTimes(2);
  });
});
