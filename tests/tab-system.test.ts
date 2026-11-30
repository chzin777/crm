import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("guias globais do CRM", () => {
  it("abre a régua de cobrança como guia ao navegar para a rota", () => {
    const tabs = readFileSync("components/TabSystem.tsx", "utf8");
    expect(tabs).toContain('{ id: "financeiro-regua", label: "Régua", href: "/financeiro/regua", icon: CalendarClock }');
    expect(tabs).toContain("getTabIdFromPath(pathname)");
  });
});
