import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatHandoffBrief, isHandoffBriefNote } from "@/lib/commercial/insights";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("timeline do /chat", () => {
  it("o resumo do transbordo não se repete no meio das mensagens (só no card fixado)", () => {
    const text = formatHandoffBrief({ customer: "Ana", interests: [], products: [], prescription: null, store: null } as unknown as Parameters<typeof formatHandoffBrief>[0]);
    expect(isHandoffBriefNote({ author: "system", text })).toBe(true);
    expect(isHandoffBriefNote({ author: "system", text: "Atendimento finalizado" })).toBe(false);
    expect(isHandoffBriefNote({ author: "agent", text })).toBe(false);
    expect(read("components/chat/MessageList.tsx")).toContain("messages.filter((message) => !isHandoffBriefNote(message))");
  });

  it("card fixado fica fora da área rolável, entre o cabeçalho e a lista", () => {
    const page = read("components/chat/ChatWorkspace.tsx");
    expect(page.indexOf("<HandoffBriefCard")).toBeGreaterThan(-1);
    expect(page.indexOf("<HandoffBriefCard")).toBeLessThan(page.search(/<MessageList\s/));
    expect(read("components/chat/HandoffBriefCard.tsx")).not.toMatch(/overflow-y/);
  });

  it("uma única rolagem vertical e mensagens em fluxo normal (sem translateY/virtualização)", () => {
    const list = read("components/chat/MessageList.tsx");
    expect(list.match(/overflow-y-auto/g)).toHaveLength(1);
    expect(list).toContain('<div className="flex flex-col gap-3">');
    expect(list).not.toMatch(/translateY|useVirtualizer/);
  });

  it("botão Avaliar agora sem margem negativa nem largura maior que o balão", () => {
    const bubble = read("components/chat/InteractiveListBubble.tsx");
    expect(bubble).not.toMatch(/-mx-|calc\(100%\+/);
    expect(bubble).not.toContain("min-w-[220px]");
  });
});
