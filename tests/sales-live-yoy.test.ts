import { describe, expect, it } from "vitest";
import { lastYearLabel, lastYearRange, minusOneYear, ordersUntil, yoyDelta } from "@/lib/sales-live/yoy";

describe("intervalo do ano passado", () => {
  it("Hoje: mesmo dia de -1 ano", () => {
    expect(lastYearRange("today", { from: "2026-11-30", to: "2026-11-30" })).toEqual({ from: "2025-11-30", to: "2025-11-30" });
    expect(lastYearLabel("today", { from: "2025-11-30", to: "2025-11-30" }, "14:20")).toBe("vs. 30/11/2025 até 14:20");
  });

  it("Esta semana: mesma semana do calendário (mesmo dia da semana)", () => {
    const ly = lastYearRange("week", { from: "2026-11-30", to: "2026-12-02" });
    expect(ly).toEqual({ from: "2025-12-01", to: "2025-12-03" });
    expect(new Date(`${ly.from}T12:00:00Z`).getUTCDay()).toBe(new Date("2026-11-30T12:00:00Z").getUTCDay());
    expect(lastYearLabel("week", ly)).toBe("vs. mesma semana/2025");
  });

  it("Este mês: mesmo mês, do dia 1 ao mesmo dia", () => {
    const ly = lastYearRange("month", { from: "2026-11-01", to: "2026-11-30" });
    expect(ly).toEqual({ from: "2025-11-01", to: "2025-11-30" });
    expect(lastYearLabel("month", ly)).toBe("vs. 11/2025");
  });

  it("Personalizado: início e fim -1 ano", () => {
    const ly = lastYearRange("custom", { from: "2026-11-01", to: "2026-11-15" });
    expect(ly).toEqual({ from: "2025-11-01", to: "2025-11-15" });
    expect(lastYearLabel("custom", ly)).toBe("vs. 01/11/2025–15/11/2025");
  });

  it("29/02 vira 28/02", () => {
    expect(minusOneYear("2028-02-29")).toBe("2027-02-28");
  });

  it("Hoje corta na mesma hora", () => {
    const orders = [{ time: "09:10" }, { time: "14:20" }, { time: "18:00" }, { time: "" }];
    expect(ordersUntil(orders, "14:20")).toHaveLength(2);
  });
});

describe("variação YoY", () => {
  it("atual maior: verde para cima", () => {
    expect(yoyDelta(1200, 1000)).toEqual({ kind: "up", pct: 20, text: "+20,0%" });
  });
  it("igual conta como para cima", () => {
    expect(yoyDelta(1000, 1000).kind).toBe("up");
  });
  it("atual menor: vermelha para baixo", () => {
    const d = yoyDelta(750, 1000);
    expect(d.kind).toBe("down");
    expect(d.text).toBe("-25,0%");
  });
  it("base zero não gera NaN/Infinity", () => {
    expect(yoyDelta(500, 0)).toEqual({ kind: "new", pct: null, text: "Novo" });
    expect(yoyDelta(0, 0)).toEqual({ kind: "none", pct: null, text: "—" });
    expect(yoyDelta(NaN, 100).kind).toBe("none");
  });
});
