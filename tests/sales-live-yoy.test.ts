import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { periodRange, shiftDay } from "@/lib/sales-live/feed";
import {
  clockOf, cutoffGap, formatPct, ordersUntil, sameWeekdayLastYear, shiftYear, weekdayOccurrence, weekdayOf, yoyChange, yoyLabel, yoyPairs, yoyPairsDetail, yoyRange,
} from "@/lib/sales-live/yoy";

const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

describe("intervalo do ano passado (YoY)", () => {
  const today = "2026-11-30";

  it("Hoje: seg 30/11/2026 (5ª segunda) pareia com a última segunda de nov/2025 (24/11), sem vazar para 01/12/2025", () => {
    expect(weekdayOf(today)).toBe("Seg");
    expect(weekdayOccurrence(today)).toBe(5);
    const last = yoyRange("today", periodRange("today", today));
    expect(last).toMatchObject({ from: "2025-11-24", to: "2025-11-24", lastOfTo: "2025-11-24", days: ["2025-11-24"] });
    expect(last.from).not.toBe("2025-12-01");
    expect(yoyLabel("today", last, "11:40")).toBe("vs. Seg, 24/11/2025 até 11:40");
  });

  it("mesmo dia da semana mais próximo da mesma data, sem sair do mês", () => {
    expect(sameWeekdayLastYear("2026-12-14")).toBe("2025-12-15"); // seg 14/12 ↔ seg 15/12 (não seg 08/12)
    expect(sameWeekdayLastYear("2026-11-02")).toBe("2025-11-03"); // 1ª segunda
    expect(sameWeekdayLastYear("2026-11-23")).toBe("2025-11-24"); // 4ª segunda
    expect(sameWeekdayLastYear("2026-12-31")).toBe("2025-12-25"); // 5ª quinta de dez/26; dez/25 só tem 4 quintas (4..25)
    expect(sameWeekdayLastYear("2026-12-29")).toBe("2025-12-30"); // 5ª terça existe em dez/25 (2..30)
    expect(sameWeekdayLastYear("2028-02-29")).toBe("2027-02-23"); // 5ª terça de fev bissexto → última terça de fev/27 (2, 9, 16, 23)
    // Varredura de dois anos (com bissexto): sempre o mesmo dia da semana e sempre no mesmo mês.
    const noon = (value: string) => Date.parse(`${value}T12:00:00Z`);
    for (let day = "2027-01-01"; day <= "2028-12-31"; day = new Date(noon(day) + 86_400_000).toISOString().slice(0, 10)) {
      const last = sameWeekdayLastYear(day);
      expect(weekday(last)).toBe(weekday(day));
      expect(last.slice(5, 7)).toBe(day.slice(5, 7));
      expect(Number(last.slice(0, 4))).toBe(Number(day.slice(0, 4)) - 1);
      const base = shiftYear(day);
      const offset = Math.round((noon(last) - noon(base)) / 86_400_000);
      expect(Math.abs(offset)).toBeLessThanOrEqual(6);
      // Passou de 3 dias só quando o par mais próximo (do outro lado) cairia no mês vizinho.
      if (Math.abs(offset) > 3) expect(shiftDay(base, offset > 0 ? offset - 7 : offset + 7).slice(5, 7)).not.toBe(day.slice(5, 7));
    }
  });

  it("Esta semana: cada dia pareia no próprio mês (semana que cruza nov/dez não mistura)", () => {
    const wed = yoyRange("week", periodRange("week", "2026-11-25"));
    expect(wed).toMatchObject({ from: "2025-11-24", to: "2025-11-26" });
    expect(wed.pairs.map((item) => item.last)).toEqual(["2025-11-24", "2025-11-25", "2025-11-26"]);
    // Seg 30/11/2026 a Qua 02/12/2026: novembro pareia em novembro, dezembro em dezembro.
    const cross = yoyRange("week", { from: "2026-11-30", to: "2026-12-02" });
    expect(cross.pairs).toEqual([
      { day: "2026-11-30", last: "2025-11-24" },
      { day: "2026-12-01", last: "2025-12-02" },
      { day: "2026-12-02", last: "2025-12-03" },
    ]);
    expect(cross.days).toEqual(["2025-11-24", "2025-12-02", "2025-12-03"]);
    for (const item of cross.pairs) {
      expect(item.last.slice(5, 7)).toBe(item.day.slice(5, 7));
      expect(weekday(item.last)).toBe(weekday(item.day));
    }
    expect(yoyPairsDetail(cross.pairs)).toBe("Seg 30/11/2026 ↔ Seg 24/11/2025\nTer 01/12/2026 ↔ Ter 02/12/2025\nQua 02/12/2026 ↔ Qua 03/12/2025");
  });

  it("Este mês e Personalizado: mesma data −1 ano, dia a dia, sem sair do mês; 29/02 vira 28/02", () => {
    const month = yoyRange("month", periodRange("month", today));
    expect(month).toMatchObject({ from: "2025-11-01", to: "2025-11-30", lastOfTo: "2025-11-30" });
    expect(month.pairs).toHaveLength(30);
    expect(month.pairs.every((item) => item.last.slice(5, 7) === "11")).toBe(true);
    expect(yoyRange("custom", { from: "2026-11-01", to: "2026-11-15" })).toMatchObject({ from: "2025-11-01", to: "2025-11-15" });
    expect(shiftYear("2028-02-29")).toBe("2027-02-28");
    expect(yoyPairs("custom", { from: "2028-02-28", to: "2028-03-01" }).map((item) => item.last)).toEqual(["2027-02-28", "2027-02-28", "2027-03-01"]);
  });

  it("rótulos explícitos", () => {
    expect(yoyLabel("today", { from: "2025-11-24", to: "2025-11-24" }, "11:40")).toBe("vs. Seg, 24/11/2025 até 11:40");
    expect(yoyLabel("week", { from: "2025-11-24", to: "2025-11-24" }, null)).toBe("vs. Seg, 24/11/2025");
    expect(yoyLabel("month", { from: "2025-11-01", to: "2025-11-30" }, null)).toBe("vs. 11/2025");
    expect(yoyLabel("month", { from: "2025-11-01", to: "2025-11-15" }, "10:00")).toBe("vs. 11/2025 (até dia 15 até 10:00)");
    expect(yoyLabel("week", { from: "2025-11-24", to: "2025-11-26" }, null)).toBe("vs. mesmos dias/2025 (Seg 24/11 a Qua 26/11)");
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

  it("recorte de horário: fuso de Brasília e hora não preenchida (00:00) nunca cortam venda indevidamente", () => {
    const orders = [
      { at: "2025-12-01T03:00:00.000Z", day: "2025-12-01", time: "--:--" }, // sem hora (00:00 BRT de preenchimento)
      { at: "2025-12-02T01:30:00.000Z", day: "2025-12-01", time: "22:30" }, // 22:30 BRT ainda é dia 01 (01:30 UTC do dia 02)
      { at: "2025-12-01T14:20:00.000Z", day: "2025-12-01", time: "08:05" }, // pedido de outro dia faturado às 11:20: vale a nota
      { at: "2025-12-01T12:00:00.000Z" }, // retrato antigo sem dia: dia pelo instante em BRT (09:00)
    ];
    expect(ordersUntil(orders, "2025-12-01", "11:40").map((order) => order.time ?? "antigo")).toEqual(["--:--", "08:05", "antigo"]);
    expect(ordersUntil(orders, "2025-12-01", "11:00").map((order) => order.time ?? "antigo")).toEqual(["--:--", "antigo"]);
    expect(ordersUntil(orders, "2025-12-01", "23:59")).toHaveLength(4);
  });

  it("diferença entre o recorte e o dia inteiro só aparece quando é relevante", () => {
    expect(cutoffGap(10_000, 18_500)).toBe(8500);
    expect(cutoffGap(10_000, 10_050)).toBe(0); // < 1%
    expect(cutoffGap(0, 300)).toBe(300);
    expect(cutoffGap(500, 500)).toBe(0);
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
  it("variação percentual arredondada a 1 casa", () => {
    expect(yoyChange(10_333, 9_000)).toEqual({ pct: 14.8, direction: "up" });
    expect(yoyChange(8_000, 9_000)).toEqual({ pct: -11.1, direction: "down" });
    expect(formatPct(14.8)).toBe("+14,8%");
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

describe("mês cheio do ano passado (Este mês)", () => {
  it("vai do dia 01 ao último dia do mesmo mês do ano anterior", async () => {
    const { fullMonthLastYear } = await import("@/lib/sales-live/yoy");
    expect(fullMonthLastYear("2026-12-01")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(fullMonthLastYear("2025-02-01")).toEqual({ from: "2024-02-01", to: "2024-02-29" });
    expect(fullMonthLastYear("2026-11-01")).toEqual({ from: "2025-11-01", to: "2025-11-30" });
  });

  it("percentual atingido = atual ÷ mês cheio; sem base fica null", async () => {
    const { monthReachPct } = await import("@/lib/sales-live/yoy");
    expect(monthReachPct(250, 1000)).toBe(25);
    expect(monthReachPct(1200, 1000)).toBe(120);
    expect(monthReachPct(100, 0)).toBeNull();
  });
});
