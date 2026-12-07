import { describe, expect, it } from "vitest";
import { durationLabel, engagementByHour } from "@/lib/campaign-engagement";

describe("campaign engagement", () => {
  it("fills the 24 hours, totals and the best hour by replies", () => {
    const result = engagementByHour([
      { kind: "read", hour: null, total: 30, medianMinutes: 25.4 },
      { kind: "read", hour: 9, total: 20, medianMinutes: 10 },
      { kind: "read", hour: 14, total: 10, medianMinutes: 50 },
      { kind: "replied", hour: null, total: 5, medianMinutes: 70 },
      { kind: "replied", hour: 14, total: 4, medianMinutes: 60 },
      { kind: "replied", hour: 9, total: 1, medianMinutes: 80 },
    ]);
    expect(result.hours).toHaveLength(24);
    expect(result.hours[9]).toEqual({ hour: 9, read: 20, replied: 1 });
    expect(result.read).toBe(30);
    expect(result.replied).toBe(5);
    expect(result.medianReadMinutes).toBe(25);
    expect(result.bestHour).toBe(14);
  });

  it("uses reads for the best hour when nobody replied, and null without data", () => {
    expect(engagementByHour([{ kind: "read", hour: 8, total: 3, medianMinutes: 5 }]).bestHour).toBe(8);
    expect(engagementByHour([]).bestHour).toBeNull();
  });

  it("formats durations", () => {
    expect(durationLabel(null)).toBe("—");
    expect(durationLabel(25)).toBe("25 min");
    expect(durationLabel(80)).toBe("1 h 20 min");
    expect(durationLabel(120)).toBe("2 h");
    expect(durationLabel(4320)).toBe("3 dias");
  });
});
