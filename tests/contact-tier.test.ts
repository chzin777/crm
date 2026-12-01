import { describe, expect, it } from "vitest";
import { contactTier } from "@/lib/scoring";

describe("nível do cliente no /chat (contactTier)", () => {
  it("mostra o nível gravado sem recalcular", () => {
    expect(contactTier({ tier: "DIAMANTE", score: 900, scoreUpdatedAt: new Date() })).toBe("DIAMANTE");
    expect(contactTier({ tier: "OURO", score: 0, scoreUpdatedAt: new Date() })).toBe("OURO");
    expect(contactTier({ tier: "PRATA", score: 150, scoreUpdatedAt: null })).toBe("PRATA");
    expect(contactTier({ tier: "BRONZE", score: 20, scoreUpdatedAt: null })).toBe("BRONZE");
    expect(contactTier({ tier: "BRONZE", score: 0, scoreUpdatedAt: "2026-11-01T00:00:00Z" })).toBe("BRONZE");
  });

  it("sem nível: Bronze padrão de quem nunca pontuou ou valor inválido", () => {
    expect(contactTier({ tier: "BRONZE", score: 0, scoreUpdatedAt: null })).toBeNull();
    expect(contactTier({ tier: "VIP", score: 10, scoreUpdatedAt: new Date() })).toBeNull();
    expect(contactTier({ tier: null })).toBeNull();
  });
});
