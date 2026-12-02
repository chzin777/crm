import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { failureGroup, failureNote, groupFailures } from "@/lib/nps-failures";

// Os três textos gravados hoje em produção (nps_dispatches).
const UNDELIVERABLE = "131026: Message Undeliverable.";
const WINDOW_BOTH = "(#131047) Message failed to send because more than 24 hours have passed since the customer last replied to this number. [testado com e sem o 9º dígito]";
const WINDOW = "131047: Message failed to send because more than 24 hours have passed since the customer last replied to this number.";

describe("motivos de falha do NPS em português", () => {
  it("traduz os códigos da Meta sem inglês nem código cru no título", () => {
    expect(failureGroup(UNDELIVERABLE)).toMatchObject({ key: "meta-131026", title: "Não foi possível entregar no WhatsApp", code: 131026 });
    expect(failureGroup(WINDOW)).toMatchObject({ key: "meta-131047", title: "Fora da janela de 24 horas", code: 131047 });
    expect(failureGroup(null)).toMatchObject({ key: "sem-motivo", title: "Sem motivo informado" });
    for (const reason of [UNDELIVERABLE, WINDOW, WINDOW_BOTH]) expect(failureGroup(reason).title).not.toMatch(/message|\d{6}/i);
  });

  it("consolida variações do mesmo erro e a soma bate com o total de falhas", () => {
    const rows = [
      ...Array.from({ length: 23 }, () => ({ status: "failed", failureReason: UNDELIVERABLE })),
      ...Array.from({ length: 5 }, () => ({ status: "failed", failureReason: WINDOW_BOTH })),
      ...Array.from({ length: 4 }, () => ({ status: "failed", failureReason: WINDOW })),
      { status: "read", failureReason: null },
    ];
    const groups = groupFailures(rows);
    expect(groups.map((item) => [item.key, item.count])).toEqual([["meta-131026", 23], ["meta-131047", 9]]);
    expect(groups[1].bothVariants).toBe(5);
    expect(groups.reduce((sum, item) => sum + item.count, 0)).toBe(32);
  });

  it("observação de cada tentativa: 9º dígito testado e detalhe técnico separado", () => {
    expect(failureNote(WINDOW_BOTH)).toEqual({ bothVariants: true, technical: "(#131047) Message failed to send because more than 24 hours have passed since the customer last replied to this number." });
    expect(failureNote(UNDELIVERABLE).bothVariants).toBe(false);
  });

  it("tela: motivo clicável abre o modal com os números, busca e copiar", () => {
    const panel = readFileSync("components/NpsWhatsappPanel.tsx", "utf8");
    const dialog = readFileSync("components/nps/NpsFailuresDialog.tsx", "utf8");
    expect(panel).toContain("<NpsFailuresDialog");
    expect(panel).toContain("Ver números");
    expect(dialog).toContain("<EntityDialog");
    expect(dialog).toContain('aria-label="Buscar números com falha"');
    expect(dialog).toContain("Testado com e sem o 9º dígito");
    expect(dialog).toContain("navigator.clipboard.writeText");
  });
});
