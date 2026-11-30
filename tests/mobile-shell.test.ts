import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BOTTOM_SHORTCUTS, MENU_ITEMS, pageTitle } from "@/components/nav-items";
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
    expect(read("components/MobileNav.tsx")).toContain("<Sidebar mobile />");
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
