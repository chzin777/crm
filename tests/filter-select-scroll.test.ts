import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync("components/dashboard/DashboardKit.tsx", "utf8");
const filterSelect = source.slice(source.indexOf("export function FilterSelect"), source.indexOf("export function DateRange"));

describe("FilterSelect (/atendentes e demais filtros): rolar a lista não fecha o menu", () => {
  it("scroll dentro do painel é ignorado; só a rolagem da página fecha", () => {
    expect(filterSelect).toContain("panelRef.current?.contains(event.target as Node)");
    expect(filterSelect).toContain('window.addEventListener("scroll", scrolled, true)');
    expect(filterSelect).not.toContain('window.addEventListener("scroll", reposition, true)');
  });

  it("lista com altura limitada, rolagem contida e roda/toque sem propagar", () => {
    expect(filterSelect).toMatch(/max-h-64[^"]*overflow-y-auto[^"]*overscroll-contain|max-h-64[^"]*overscroll-contain/);
    expect(filterSelect).toContain("onWheel={(event) => event.stopPropagation()}");
    expect(filterSelect).toContain("onTouchMove={(event) => event.stopPropagation()}");
  });

  it("clique fora continua fechando (botão e painel são o lado de dentro)", () => {
    expect(filterSelect).toContain("buttonRef.current?.contains(target) || panelRef.current?.contains(target)");
    expect(filterSelect).toContain('document.addEventListener("mousedown", close)');
  });
});
