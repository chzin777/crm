import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scopeToTimeline } from "@/lib/chat/timeline-guard";

const page = readFileSync("components/chat/ChatWorkspace.tsx", "utf8");

describe("troca rápida de conversa no /chat", () => {
  it("nenhum componente irmão repete a chave da conversa (chave repetida mantinha a timeline antiga montada)", () => {
    // Cada painel da conversa aberta tem chave própria: lista, composer, menu, painel do cliente e diálogo.
    expect(page).not.toMatch(/key=\{open\.id\}/);
    const keys = [...page.matchAll(/key=\{`\$\{open\.id\}-([a-z]+)`\}/g)].map((match) => match[1]);
    expect(keys).toEqual(expect.arrayContaining(["messages", "composer", "brief", "approval", "menu", "panel", "details"]));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("detalhe da conversa anterior é cancelado (AbortController) e resposta atrasada é ignorada", () => {
    expect(page).toMatch(/const controller = new AbortController\(\);\s*void loadDetail\(selectedId, controller\.signal\)/);
    expect(page).toContain("return () => controller.abort();");
    expect(page).toContain("if (signal?.aborted || selectedRef.current !== id) return;");
  });

  it("agendados de outra conversa não entram na timeline aberta", () => {
    expect(page).toMatch(/loadScheduled = useCallback\(async \(id: string\) => \{[\s\S]*?if \(selectedRef\.current !== id\) return;[\s\S]*?setScheduled\(items\)/);
  });

  it("mensagens de outra conversa são descartadas antes de chegar à tela", () => {
    const own = { id: "m1", conversationId: "B", author: "customer", text: "oi", createdAt: new Date().toISOString() };
    const other = { ...own, id: "m2", conversationId: "A" };
    const scoped = scopeToTimeline([own, other], "B", []);
    expect(scoped.map((message) => message.id)).toEqual(["m1"]);
  });

  it("timeline em fluxo normal com uma só rolagem", () => {
    const list = readFileSync("components/chat/MessageList.tsx", "utf8");
    expect(list.match(/overflow-y-auto/g)).toHaveLength(1);
    expect(list).not.toMatch(/useVirtualizer|translateY|content-visibility/);
  });
});
