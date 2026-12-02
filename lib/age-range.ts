/**
 * Faixa etária do VMSet (TAB_DADOS_DINAMICOS.FAIXA_ETARIA) guardada em Contact.ageRange como código estável.
 * A normalização no banco é a função crm_age_range (prisma/contact-age-range.sql); esta é a mesma regra em TS.
 */

/** "sem_idade" só existe no filtro: no cadastro é NULL (VMSet "SEM IDADE", vazio ou não sincronizado). */
export const AGE_RANGE_OPTIONS = [
  { value: "ate_20", label: "Até 20 anos" },
  { value: "21_30", label: "21 a 30 anos" },
  { value: "31_40", label: "31 a 40 anos" },
  { value: "41_50", label: "41 a 50 anos" },
  { value: "51_60", label: "51 a 60 anos" },
  { value: "61_70", label: "61 a 70 anos" },
  { value: "71_80", label: "71 a 80 anos" },
  { value: "80_mais", label: "Acima de 80 anos" },
  { value: "sem_idade", label: "Sem idade informada" },
] as const;

export const AGE_RANGE_CODES: readonly string[] = AGE_RANGE_OPTIONS.map((option) => option.value).filter((value) => value !== "sem_idade");

export const ageRangeLabel = (code: string | null | undefined) =>
  AGE_RANGE_OPTIONS.find((option) => option.value === (code || "sem_idade"))?.label ?? "Sem idade informada";

/** Mesmo resultado de crm_age_range(): "04-ENTRE 41 E 50" → "41_50"; "09-SEM IDADE"/vazio → null. */
export function normalizeAgeRange(raw: string | null | undefined): string | null {
  const value = (raw ?? "").replace(/^\s*\d+\s*-\s*/, "").trim().toUpperCase();
  if (!value || value.includes("SEM IDADE")) return null;
  if (/^AT[EÉ] 20/.test(value)) return "ate_20";
  const between = /^ENTRE (\d+) E (\d+)/.exec(value);
  if (between) {
    const code = `${between[1]}_${between[2]}`;
    return AGE_RANGE_CODES.includes(code) ? code : null;
  }
  if (value.startsWith("ACIMA DE 80")) return "80_mais";
  return null;
}
