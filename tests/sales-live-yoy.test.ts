import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { periodRange } from "@/lib/sales-live/feed";
import { clockOf, formatPct, ordersUntil, shiftYear, yoyChange, yoyLabel, yoyRange } from "@/lib/sales-live/yoy";

const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

describe("intervalo do ano passado (YoY)", () => {
  const today = "2026-11-30";

  it("Hoje: mesmo dia do ano passado", () => {
    expect(yoyRange("today", periodRange("today", today))).toEqual({ from: "2025-11-30", to: "2025-11-30" });
  });

  it("Esta semana: mesma semana do calendário (mesmo dia da semana no início e no fim)", () => {
    const range = periodRange("week", today); // segunda 30/11/2026
    const last = yoyRange("week", range);
    expect(last).toEqual({ from: "2025-12-01", to: "2025-12-01" });
    expect(weekday(last.from)).toBe(weekday(range.from));
    const wed = periodRange("week", "2026-11-25");
    const lastWed = yoyRange("week", wed);
    expect(lastWed).toEqual({ from: "2025-11-24", to: "2025-11-26" });
    expect(weekday(lastWed.to)).toBe(weekday(wed.to));
  });

  it("Este mês: mesmo mês do ano passado até o mesmo dia", () => {
    expect(yoyRange("month", periodRange("month", today))).toEqual({ from: "2025-11-01", to: "2025-11-30" });
  });

  it("Personalizado: início e fim −1 ano; 29/02 vira 28/02", () => {
    expect(yoyRange("custom", { from: "2026-11-01", to: "2026-11-15" })).toEqual({ from: "2025-11-01", to: "2025-11-15" });
    expect(shiftYear("2028-02-29")).toBe("2027-02-28");
  });

  it("rótulos explícitos", () => {
    expect(yoyLabel("today", { from: "2025-11-30", to: "2025-11-30" }, "11:40")).toBe("vs. 30/11/2025 até 11:40");
    expect(yoyLabel("month", { from: "2025-11-01", to: "2025-11-30" }, null)).toBe("vs. 11/2025");
    expect(yoyLabel("month", { from: "2025-11-01", to: "2025-11-15" }, "10:00")).toBe("vs. 11/2025 (até dia 15 até 10:00)");
    expect(yoyLabel("week", { from: "2025-11-24", to: "2025-11-26" }, null)).toBe("vs. mesma semana/2025 (24/11 a 26/11)");
    expect(yoyLabel("custom", { from: "2025-11-01", to: "2025-11-15" }, null)).toBe("vs. 01/11/2025 a 15/11/2025");
  });

  it("dia em andamento: no ano passado só pedidos até a mesma hora", () => {
    const orders = [
      { at: "2025-11-30T13:00:00.000Z", day: "2025-11-30" }, // 10:00 BRT
      { at: "2025-11-30T18:00:00.000Z", day: "2025-11-30" }, // 15:00 BRT
      { at: "2025-11-29T20:00:00.000Z", day: "2025-11-29" }, // outro dia: sempre entra
    ];
    expect(clockOf(orders[0].at)).toBe("10:00");
    expect(ordersUntil(orders, "2025-11-30", "11:40")).toHaveLength(2);
    expect(ordersUntil(orders, "2025-11-30", null)).toHaveLength(3);
  });
});

describe("variação e seta", () => {
  it("atual maior: verde para cima", () => {
    expect(yoyChange(120_000, 100_000)).toEqual({ pct: 20, direction: "up" });
    expect(formatPct(20)).toBe("+20,0%");
  });
  it("atual menor: vermelha para baixo", () => {
    expect(yoyChange(75_000, 100_000)).toEqual({ pct: -25, direction: "down" });
    expect(formatPct(-25)).toBe("−25,0%");
  });
  it("igual conta como para cima (0%)", () => {
    expect(yoyChange(100, 100)).toEqual({ pct: 0, direction: "up" });
  });
  it("base zero nunca vira NaN/Infinity", () => {
    expect(yoyChange(500, 0)).toEqual({ pct: null, direction: "new" });
    expect(yoyChange(0, 0)).toEqual({ pct: null, direction: "flat" });
  });
  it("componente usa seta verde/vermelha e Novo na base zero", () => {
    const page = readFileSync("app/vendas/ao-vivo/page.tsx", "utf8");
    expect(page).toContain("<YoyCompare");
    expect(page).toMatch(/up \? "bg-emerald-400\/15 text-emerald-300" : down \? "bg-red-400\/15 text-red-300"/);
    expect(page).toContain('"Novo"');
    expect(page.indexOf("<YoyCompare")).toBeGreaterThan(page.indexOf("crm.orders} ped."));
  });
});
