import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BOTTOM_SHORTCUTS, MENU_ITEMS, NAV_GROUPS, TOP_ITEMS, activeNavHref, pageTitle } from "@/components/nav-items";
import { canAccessModule, moduleForPath } from "@/lib/permissions";

const read = (path: string) => readFileSync(path, "utf8");

describe("navegação mobile", () => {
  it("título da página no cabeçalho do celular", () => {
    expect(pageTitle("/vendas/ao-vivo")).toBe("Vendas ao vivo");
    expect(pageTitle("/nps")).toBe("Pesquisas NPS");
    expect(pageTitle("/vendas/metas")).toBe("Metas de vendedores");
    expect(pageTitle("/contatos/123")).toBe("Contatos & Clientes");
    expect(pageTitle("/manual")).toBe("Manual do sistema");
    expect(pageTitle("/rota-desconhecida")).toBe("Óticas Brasil");
  });

  it("atalhos da barra inferior existem no menu e respeitam as permissões", () => {
    for (const href of BOTTOM_SHORTCUTS) expect(MENU_ITEMS.some((item) => item.href === href)).toBe(true);
    const onlyChat = { chat: true } as Record<string, boolean>;
    const visible = BOTTOM_SHORTCUTS.filter((href) => canAccessModule(moduleForPath(href), onlyChat as never));
    expect(visible).toContain("/chat");
    expect(visible).not.toContain("/vendas/ao-vivo");
  });

  it("menu do celular usa a mesma lista da sidebar (mesmo RBAC)", () => {
    expect(read("components/Sidebar.tsx")).toContain("MENU_ITEMS");
    expect(read("components/MobileNav.tsx")).toContain("<Sidebar mobile onSearch={onSearch} />");
  });

  it("gaveta fecha no ESC, no fundo e ao tocar em link; barra some no teclado e na conversa", () => {
    const nav = read("components/MobileNav.tsx");
    expect(nav).toContain('event.key === "Escape"');
    expect(nav).toContain('closest("a")');
    expect(nav).toContain("createPortal(");
    expect(nav).toMatch(/inConversation \|\| typing/);
    expect(nav).toContain("safe-area-inset-bottom");
    expect(nav).toContain("h-11 w-11");
  });

  it("shell sem rolagem horizontal; abas do desktop escondidas no celular", () => {
    const shell = read("components/CrmShell.tsx");
    expect(shell).toContain("overflow-x-hidden");
    expect(shell).toContain("<MobileHeader");
    expect(shell).toContain("<MobileBottomBar");
    expect(shell).toMatch(/hidden h-\[92px\][^"]*lg:flex/);
  });

  it("campos com 16 px no celular (sem zoom no iPhone) e viewport com safe-area", () => {
    expect(read("app/globals.css")).toMatch(/max-width: 767px[\s\S]*font-size: 16px/);
    expect(read("app/layout.tsx")).toContain('viewportFit: "cover"');
  });
});

describe("grupos da sidebar", () => {
  it("todo item do menu está em exatamente um grupo (ou solto no topo), sem rota perdida", () => {
    const placed = [...TOP_ITEMS, ...NAV_GROUPS.flatMap((group) => group.hrefs)];
    expect(new Set(placed).size).toBe(placed.length);
    expect([...placed].sort()).toEqual(MENU_ITEMS.map((item) => item.href).sort());
  });

  it("domínios separados: atendimento, vendas, clientes, marketing, financeiro e administração", () => {
    const groupOf = (href: string) => NAV_GROUPS.find((group) => group.hrefs.includes(href))?.id;
    expect(NAV_GROUPS.map((group) => group.id)).toEqual(["atendimento", "vendas", "clientes", "marketing", "financeiro", "administracao"]);
    expect(groupOf("/chat")).toBe("atendimento");
    expect(groupOf("/filas")).toBe("atendimento");
    expect(groupOf("/vendas/metas")).toBe("vendas");
    expect(groupOf("/contatos")).toBe("clientes");
    expect(groupOf("/brasil-points")).toBe("clientes");
    expect(groupOf("/campanhas")).toBe("marketing");
    expect(groupOf("/financeiro/regua")).toBe("financeiro");
    expect(groupOf("/permissoes")).toBe("administracao");
    expect(groupOf("/configuracoes")).toBe("administracao");
  });

  it("estado ativo considera subrotas e o item mais específico", () => {
    expect(activeNavHref("/vendas/metas/123")).toBe("/vendas/metas");
    expect(activeNavHref("/financeiro/campanhas/abc")).toBe("/financeiro/campanhas");
    expect(activeNavHref("/campanhas/abc")).toBe("/campanhas");
    expect(activeNavHref("/")).toBe("/");
    expect(activeNavHref("/manual")).toBeNull();
  });
});
