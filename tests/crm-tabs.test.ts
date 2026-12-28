import { describe, expect, it } from "vitest";
import { MENU_ITEMS } from "@/components/nav-items";
import { closeTab, openTab, parseTabs, tabForPath } from "@/lib/crm-tabs";

describe("abas do topo", () => {
  it("toda tela do menu tem a própria aba", () => {
    for (const item of MENU_ITEMS) expect(tabForPath(item.href)).toBe(item.href);
    expect(tabForPath("/contatos/abc")).toBe("/contatos");
    expect(tabForPath("/manual")).toBe("/manual");
    expect(tabForPath("/nao-existe")).toBeNull();
  });
  it("lê as abas guardadas e descarta as desconhecidas e repetidas", () => {
    expect(parseTabs(JSON.stringify({ open: ["/chat", "/chat", "painel", 3] }))).toEqual(["/chat"]);
    expect(parseTabs("{quebrado")).toEqual(["/painel"]);
    expect(parseTabs(null)).toEqual(["/painel"]);
  });
  it("telas da mesma seção dividem a aba", () => {
    expect(openTab(["/painel", "/vendas/metas", "/chat"], "/vendas/campanhas")).toEqual(["/painel", "/vendas/campanhas", "/chat"]);
    expect(openTab(["/painel"], "/chat")).toEqual(["/painel", "/chat"]);
    expect(openTab(["/painel"], null)).toEqual(["/painel"]);
  });
  it("ao fechar a aba atual vai para a vizinha; fechar outra não troca de tela", () => {
    expect(closeTab(["/painel", "/chat", "/nps"], "/chat", "/chat")).toEqual({ open: ["/painel", "/nps"], next: "/painel" });
    expect(closeTab(["/chat", "/nps"], "/chat", "/chat")).toEqual({ open: ["/nps"], next: "/nps" });
    expect(closeTab(["/chat", "/nps"], "/chat", "/nps")).toEqual({ open: ["/chat"], next: null });
  });
});
