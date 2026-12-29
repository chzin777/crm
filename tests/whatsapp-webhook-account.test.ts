import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const recordInbound = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/chat/automation", () => ({ runAutomation: vi.fn() }));
vi.mock("@/lib/chat/events", () => ({ notifyChatChange: vi.fn() }));
vi.mock("@/lib/chat/inbound", () => ({ isCustomerMessage: () => true, recordEcho: vi.fn(), recordInbound, recordReaction: vi.fn() }));
vi.mock("@/lib/bulk-dispatch", () => ({ markBulkItemFailed: vi.fn() }));
vi.mock("@/lib/marketing-opt-out-db", () => ({ applyOptOutCommand: vi.fn() }));
vi.mock("@/lib/chat/outbound", () => ({ sendAutomaticMessage: vi.fn() }));
vi.mock("@/lib/monitoring/error-reporter", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/automations/engine-db", () => ({ emitInboundMessageById: vi.fn() }));
vi.mock("@/lib/campaigns", () => ({ syncCampaignTemplateStatus: vi.fn() }));
vi.mock("@/lib/engagement", () => ({ addEngagement: vi.fn(), clearInvalidWhatsApp: vi.fn(), ENGAGEMENT_POINTS: {}, INVALID_NUMBER_CODES: new Set(), markInvalidWhatsApp: vi.fn() }));
vi.mock("@/lib/chat/distribution", () => ({ distributeWaiting: vi.fn() }));
vi.mock("@/lib/chat/phone-fallback", () => ({ confirmPhoneFallback: vi.fn(), tryPhoneFallback: vi.fn(), withLateMessage: vi.fn() }));
vi.mock("@/lib/nps-dispatch", () => ({ applyNpsDispatchStatus: vi.fn() }));
vi.mock("@/lib/billing/service", () => ({ applyBillingDispatchStatus: vi.fn() }));
vi.mock("@/lib/referrals/server", () => ({ attachReferralFromMessage: vi.fn() }));
vi.mock("@/lib/ecommerce-integration", () => ({ sendEcommerceIntegrationEvent: vi.fn() }));

import { POST } from "@/app/api/whatsapp/webhook/route";
import { isOwnWhatsAppAccount } from "@/lib/whatsapp-webhook-account";

function send(account: string) {
  const body = JSON.stringify({ entry: [{ id: account, changes: [{ field: "messages", value: { metadata: { phone_number_id: "10" }, messages: [{ type: "text", text: { body: "oi" } }] } }] }] });
  const signature = `sha256=${createHmac("sha256", "segredo").update(body).digest("hex")}`;
  return POST(new Request("https://crm.test/api/whatsapp/webhook", { method: "POST", body, headers: { "x-hub-signature-256": signature } }));
}

describe("webhook do WhatsApp: cada CRM só recebe a própria conta", () => {
  beforeEach(() => {
    recordInbound.mockClear();
    vi.stubEnv("META_APP_SECRET", "segredo");
    vi.stubEnv("META_WHATSAPP_ACCOUNT_ID", "111");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("grava a mensagem da própria conta", async () => {
    expect((await send("111")).status).toBe(200);
    expect(recordInbound).toHaveBeenCalledTimes(1);
  });
  it("ignora a de outra conta e responde 200, para a Meta não reenviar", async () => {
    expect((await send("222")).status).toBe(200);
    expect(recordInbound).not.toHaveBeenCalled();
  });
  it("sem conta configurada, aceita como antes", () => {
    expect(isOwnWhatsAppAccount("222", "")).toBe(true);
  });
});
