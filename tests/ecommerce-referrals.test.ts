import { describe, expect, it } from "vitest";
import { isSiteReferralSale, parseSiteReferral, siteStatusNow } from "@/lib/referrals/ecommerce";

// Mesmo formato enviado por enqueueReferral em server/referrals.js do site
const event = {
  orderId: "c94f1d03-3d4f-46a4-82b3-42d1f8e188f1", status: "released", code: "ANA123", createdAt: "2026-12-10T15:00:00.000Z", sentAt: "2026-12-20T15:00:00.000Z",
  paidAt: "2026-12-11T15:00:00.000Z", total: 800, discount: 200, products: ["RB Aviador", ""],
  referrer: { customerId: "ab5dd7b1-a3ba-48ad-93cb-1de40793ce1f", name: "Ana Souza", phone: "(63) 99999-0000" },
  referred: { customerId: "x", name: "Bia", phone: "(63) 98888-0000" },
  reward: { amount: 80, code: "CREDABC", releasedAt: "2026-12-18T15:00:00.000Z", expiresAt: "2027-03-18T15:00:00.000Z", usedAt: null },
};

describe("indicações do site", () => {
  it("organiza o evento recebido", () => {
    const parsed = parseSiteReferral(event)!;
    expect(parsed.row).toMatchObject({ status: "released", total: 800, rewardAmount: 80, rewardCode: "CREDABC", products: ["RB Aviador"], referredPhoneDigits: "63988880000", rewardUsedAt: null });
    expect(parsed.referrer.customerId).toBe(event.referrer.customerId);
    expect(parsed.referred.customerId).toBeNull();
  });

  it("recusa evento incompleto", () => {
    expect(parseSiteReferral({ ...event, orderId: "1" })).toBeNull();
    expect(parseSiteReferral({ ...event, status: "outro" })).toBeNull();
    expect(parseSiteReferral({ ...event, sentAt: undefined })).toBeNull();
  });

  it("mostra como vencido o crédito liberado que passou da validade", () => {
    const expires = new Date("2027-03-18T15:00:00.000Z");
    expect(siteStatusNow("released", expires, new Date("2027-03-19T00:00:00Z"))).toBe("expired");
    expect(siteStatusNow("released", expires, new Date("2027-03-01T00:00:00Z"))).toBe("released");
    expect(siteStatusNow("used", expires, new Date("2027-03-19T00:00:00Z"))).toBe("used");
  });

  it("reconhece a mesma compra no VMSet e deixa as outras valerem", () => {
    const site = [{ orderedAt: new Date("2026-12-10T15:00:00Z"), paidAt: new Date("2026-12-11T15:00:00Z") }];
    expect(isSiteReferralSale("2026-12-10", site)).toBe(true);
    expect(isSiteReferralSale("2026-12-14", site)).toBe(true);
    expect(isSiteReferralSale("2026-12-09", site)).toBe(false);
    expect(isSiteReferralSale("2026-12-15", site)).toBe(false);
    expect(isSiteReferralSale("2026-12-10", [])).toBe(false);
  });
});
