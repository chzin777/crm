import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isCourtesyClosing } from "@/lib/ai/closing";
import { isPostCloseCourtesy } from "@/lib/ai/ai-close";
import { latestEnd, parseCourtesyVerdict, POST_CLOSE_INTENT_PROMPT, worthCourtesyCheck } from "@/lib/ai/post-close-intent";

describe("cortesia depois do encerramento / NPS", () => {
  it("agradecimentos e despedidas são cortesia (não abrem atendimento nem viram nome)", () => {
    for (const text of ["Disponham!", "Disponha", "disponham 🙏", "De nada", "Nada", "Valeu", "Obrigado", "Obrigada!", "tmj", "Tamo junto", "Até mais", "Obrigado pelo atendimento", "Gratidão", "Foi um prazer", "Excelente atendimento, parabéns"]) {
      expect(isCourtesyClosing(text), text).toBe(true);
    }
  });

  it("pedido, pergunta, palavra solta de ligação e descadastro não são cortesia", () => {
    for (const text of ["Quero falar com a Disponham", "Obrigado, vocês abrem sábado?", "atendimento", "foi um", "SAIR", "PARAR", "REATIVAR", "quero um óculos de sol", "8"]) {
      expect(isCourtesyClosing(text), text).toBe(false);
    }
  });

  it("dentro da janela depois do encerramento (ou da resposta da pesquisa) fica na conversa encerrada", () => {
    const answeredAt = new Date("2026-12-02T15:00:00-03:00");
    expect(isPostCloseCourtesy({ text: "Disponham!", isText: true, lastClosedAt: answeredAt, receivedAt: new Date("2026-12-02T15:05:00-03:00"), hasOpen: false })).toBe(true);
    expect(isPostCloseCourtesy({ text: "Disponham!", isText: true, lastClosedAt: answeredAt, receivedAt: new Date("2026-12-02T15:05:00-03:00"), hasOpen: true })).toBe(false);
  });

  it("a janela conta também a partir da resposta da pesquisa e a IA tem a regra de não tratar cortesia como nome", () => {
    expect(readFileSync("lib/chat/post-close.ts", "utf8")).toContain("npsFeedback.findFirst");
    expect(readFileSync("lib/ai/agent-core.ts", "utf8")).toContain("nunca é nome de pessoa, atendente ou pedido novo");
  });
});

describe("leitura da IA depois do encerramento, da pesquisa ou da exclusão", () => {
  const at = (iso: string) => new Date(iso);
  it("vale o fim mais recente dentro de 2 h (encerrada, pesquisa ou excluída)", () => {
    const received = at("2026-12-02T15:30:00-03:00");
    expect(latestEnd([{ kind: "closed", at: at("2026-12-02T14:00:00-03:00") }, { kind: "survey", at: at("2026-12-02T15:00:00-03:00") }], received)?.kind).toBe("survey");
    expect(latestEnd([{ kind: "closed", at: at("2026-12-02T10:00:00-03:00") }, { kind: "deleted", at: at("2026-12-02T15:10:00-03:00") }], received)?.kind).toBe("deleted");
    expect(latestEnd([{ kind: "closed", at: at("2026-12-02T10:00:00-03:00") }, null], received)).toBeNull();
  });

  it("descadastro e mensagem longa nunca passam pela leitura de cortesia", () => {
    expect(worthCourtesyCheck("Disponham! Que Deus abençoe")).toBe(true);
    expect(worthCourtesyCheck("SAIR")).toBe(false);
    expect(worthCourtesyCheck("PARAR")).toBe(false);
    expect(worthCourtesyCheck("x".repeat(400))).toBe(false);
  });

  it("só true explícito da IA segura a mensagem; qualquer outra resposta abre o atendimento", () => {
    expect(parseCourtesyVerdict({ cortesia: true })).toBe(true);
    expect(parseCourtesyVerdict({ cortesia: false })).toBe(false);
    expect(parseCourtesyVerdict({ cortesia: "sim" })).toBe(false);
    expect(parseCourtesyVerdict(null)).toBe(false);
    expect(POST_CLOSE_INTENT_PROMPT).toContain("NUNCA são nome de pessoa");
  });
});
