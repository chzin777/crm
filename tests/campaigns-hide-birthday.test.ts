import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { birthdayDispatchName, isBirthdayDispatch } from "@/lib/birthdays";

describe("parabéns de /aniversariantes fora de /campanhas", () => {
  it("reconhece o nome gerado pelo envio de aniversariantes (dia, semana, mês e período)", () => {
    expect(isBirthdayDispatch("Aniversariantes do dia · 02/12")).toBe(true);
    expect(isBirthdayDispatch(birthdayDispatchName("dia", { day: 2, month: 12 } as never))).toBe(true);
    expect(isBirthdayDispatch("Aniversariantes · 05/12 a 10/12")).toBe(true);
  });

  it("campanhas e etapas do pipeline com nome parecido continuam na lista", () => {
    expect(isBirthdayDispatch("Aniversariantes")).toBe(false);
    expect(isBirthdayDispatch("Black Friday")).toBe(false);
    expect(isBirthdayDispatch("Envio individual · Chat")).toBe(false);
    expect(isBirthdayDispatch(null)).toBe(false);
  });

  it("listagem de /campanhas filtra o envio de parabéns", () => {
    expect(readFileSync("app/campanhas/campaigns-view.tsx", "utf8")).toContain("!isBirthdayDispatch(job.stageName)");
  });

  it("aviso flutuante global de Envios em massa não é mais renderizado", () => {
    expect(readFileSync("components/CrmShell.tsx", "utf8")).not.toContain("BulkDispatchTracker");
    expect(readFileSync("components/BulkDispatchTracker.tsx", "utf8")).not.toContain("export function BulkDispatchTracker");
  });
});
