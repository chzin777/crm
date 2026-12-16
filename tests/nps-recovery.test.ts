import { describe, expect, it } from "vitest";
import { firstContactAfter, latestWithNegatives, needsContact, sortForRecovery } from "@/lib/nps-recovery";

const at = (day: number) => new Date(Date.UTC(2026, 11, day));

describe("recuperação de avaliações negativas", () => {
  it("só conta mensagem da equipe depois da nota e do mesmo cliente", () => {
    const answer = { contactId: "a", answeredAt: at(10) };
    const message = (contactId: string, day: number) => ({ contactId, createdAt: at(day), authorName: "Ana" });
    expect(firstContactAfter(answer, [message("a", 9), message("b", 11)])).toBeNull();
    expect(firstContactAfter(answer, [message("a", 9), message("a", 11), message("a", 12)])).toEqual({ at: at(11).toISOString(), by: "Ana" });
  });

  it("pendente é nota de 0 a 6 sem contato", () => {
    const base = { answeredAt: at(1), contactedAt: null };
    expect(needsContact({ ...base, score: 6 })).toBe(true);
    expect(needsContact({ ...base, score: 7 })).toBe(false);
    expect(needsContact({ ...base, score: 0, contactedAt: at(2).toISOString() })).toBe(false);
  });

  it("negativas sem contato sobem, e as demais seguem por data", () => {
    const rows = [
      { id: "boa", score: 10, answeredAt: at(9), contactedAt: null },
      { id: "falada", score: 2, answeredAt: at(8), contactedAt: at(9).toISOString() },
      { id: "velha", score: 3, answeredAt: at(1), contactedAt: null },
      { id: "nova", score: 5, answeredAt: at(5), contactedAt: null },
    ];
    expect(sortForRecovery(rows).map((row) => row.id)).toEqual(["nova", "velha", "boa", "falada"]);
  });

  it("o limite da lista nunca esconde uma negativa", () => {
    expect(latestWithNegatives([{ score: 10 }, { score: 9 }, { score: 8 }, { score: 1 }], 2)).toEqual([{ score: 10 }, { score: 9 }, { score: 1 }]);
  });
});
