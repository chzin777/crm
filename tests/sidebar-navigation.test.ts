import { describe, expect, it } from "vitest";
import { MENU_ITEMS, searchNav } from "@/components/nav-items";
import { parseSidebarPrefs } from "@/lib/sidebar-prefs";

const find = (query: string) => searchNav(MENU_ITEMS, query).map((item) => item.href);

describe("busca rápida do menu", () => {
  it("acha sem acento e em qualquer ordem das palavras", () => {
    expect(find("metas")[0]).toBe("/vendas/metas");
    expect(find("indicacao")).toContain("/indicacoes");
    expect(find("atendimento filas")).toContain("/filas");
    expect(find("regua")).toEqual(["/financeiro/regua"]);
  });
  it("acha as telas pelo nome do grupo e devolve tudo sem texto", () => {
    expect(find("financeiro")).toHaveLength(4);
    expect(find("  ")).toHaveLength(MENU_ITEMS.length);
    expect(find("xyzw")).toEqual([]);
  });
});

describe("preferências do menu", () => {
  it("lembra o que foi guardado e ignora valor inválido", () => {
    expect(parseSidebarPrefs('{"collapsed":true,"groups":{"vendas":true,"x":"sim"}}')).toEqual({ collapsed: true, groups: { vendas: true } });
    expect(parseSidebarPrefs("{quebrado")).toEqual({ collapsed: false, groups: {} });
    expect(parseSidebarPrefs(null)).toEqual({ collapsed: false, groups: {} });
  });
});
