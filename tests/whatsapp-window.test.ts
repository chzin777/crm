import { describe, expect, it } from "vitest";
import { insideWindow, splitByWindow, WHATSAPP_WINDOW_MS } from "@/lib/whatsapp-window";

describe("WhatsApp 24h window", () => {
  const now = Date.parse("2026-12-09T12:00:00Z");
  it("free message only before 24h since the customer's last message", () => {
    expect(insideWindow(new Date(now - WHATSAPP_WINDOW_MS + 60_000), now)).toBe(true);
    expect(insideWindow(new Date(now - WHATSAPP_WINDOW_MS), now)).toBe(false);
    expect(insideWindow(null, now)).toBe(false);
    expect(insideWindow("invalid", now)).toBe(false);
  });
  it("splits mixed recipients", () => {
    const { inside, outside } = splitByWindow([
      { id: "a", lastInboundAt: new Date(now - 3_600_000).toISOString() },
      { id: "b", lastInboundAt: new Date(now - 2 * WHATSAPP_WINDOW_MS).toISOString() },
      { id: "c", lastInboundAt: null },
    ], now);
    expect(inside.map((item) => item.id)).toEqual(["a"]);
    expect(outside.map((item) => item.id)).toEqual(["b", "c"]);
  });
});
