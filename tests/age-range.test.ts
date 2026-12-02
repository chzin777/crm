import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ageRangeLabel, normalizeAgeRange } from "@/lib/age-range";
import { getRuleField, validateRule } from "@/lib/segment-rules";

describe("faixa etária do VMSet (FAIXA_ETARIA)", () => {
  it("normaliza os formatos do VMSet (com e sem prefixo, com e sem acento)", () => {
    expect(normalizeAgeRange("04-ENTRE 41 E 50")).toBe("41_50");
    expect(normalizeAgeRange("ENTRE 21 E 30")).toBe("21_30");
    expect(normalizeAgeRange("01-ATÉ 20 ANOS")).toBe("ate_20");
    expect(normalizeAgeRange("01-ATE 20 ANOS")).toBe("ate_20");
    expect(normalizeAgeRange("08-ACIMA DE 80")).toBe("80_mais");
    expect(normalizeAgeRange("09-SEM IDADE")).toBeNull();
    expect(normalizeAgeRange("")).toBeNull();
    expect(normalizeAgeRange(null)).toBeNull();
    expect(normalizeAgeRange("ENTRE 10 E 15")).toBeNull();
  });

  it("rótulos legíveis; sem faixa vira 'Sem idade informada'", () => {
    expect(ageRangeLabel("41_50")).toBe("41 a 50 anos");
    expect(ageRangeLabel(null)).toBe("Sem idade informada");
  });

  it("vira critério de segmento (público das campanhas) com valores válidos", () => {
    expect(getRuleField("ageRange")?.type).toBe("select");
    expect(validateRule({ campo: "ageRange", operador: "eq", valor: "31_40" })).toBeNull();
    expect(validateRule({ campo: "ageRange", operador: "neq", valor: "sem_idade" })).toBeNull();
    expect(validateRule({ campo: "ageRange", operador: "eq", valor: "15_18" })).not.toBeNull();
  });

  it("SQL do público, sincronização do VMSet e função do banco usam a mesma coluna", () => {
    expect(readFileSync("app/api/segments/audience/route.ts", "utf8")).toContain('c."ageRange"');
    expect(readFileSync("scripts/vmset-sync.py", "utf8")).toContain("crm_age_range(s.raw->>'FAIXA_ETARIA')");
    expect(readFileSync("prisma/contact-age-range.sql", "utf8")).toContain('ADD COLUMN IF NOT EXISTS "ageRange"');
  });
});
