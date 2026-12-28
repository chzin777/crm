import { describe, expect, it } from "vitest";
import { MENU_ITEMS, NAV_GROUPS, NAV_SECTIONS, menuButtons, navByHref, searchNav } from "@/components/nav-items";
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

describe("telas juntas num botão só", () => {
  const items = (...hrefs: string[]) => hrefs.map((href) => navByHref(href)!);
  it("junta as telas liberadas da mesma seção", () => {
    expect(menuButtons(items("/chat", "/usuarios", "/permissoes")).map(({ label, href, hrefs }) => [label, href, hrefs])).toEqual([
      ["Conversas", "/chat", ["/chat"]],
      ["Usuários e acessos", "/usuarios", ["/usuarios", "/permissoes"]],
    ]);
  });
  it("quem só acessa uma delas vê o nome e o endereço dessa tela", () => {
    expect(menuButtons(items("/atendentes"))).toEqual([{ ...navByHref("/atendentes")!, hrefs: ["/atendentes"] }]);
  });
  it("toda seção tem telas do menu, no mesmo grupo", () => {
    for (const { hrefs } of NAV_SECTIONS) expect(NAV_GROUPS.some((group) => hrefs.every((href) => group.hrefs.includes(href)))).toBe(true);
  });
});

describe("preferências do menu", () => {
  it("lembra o que foi guardado e ignora valor inválido", () => {
    expect(parseSidebarPrefs('{"collapsed":true,"groups":{"vendas":true,"x":"sim"}}')).toEqual({ collapsed: true, groups: { vendas: true } });
    expect(parseSidebarPrefs("{quebrado")).toEqual({ collapsed: false, groups: {} });
    expect(parseSidebarPrefs(null)).toEqual({ collapsed: false, groups: {} });
  });
});
