import type { Region } from "@/lib/inteligencia/types";

/** Unidades internas que não vendem ao público (mesma regra do CRM). */
export const NON_RETAIL = /\b(ADM|ADMINISTRATIV\w*|M3 PROCESSO|DEPOSITO|DEPÓSITO|CENTRO DISTRIBUI\w*|CD|LABORATORIO|LABORATÓRIO|INDUSTRIA|INDÚSTRIA|PARTICIPACOES|PARTICIPAÇÕES)\b/i;

export function storeCode(name: string): string | null {
  const match = /\bLJ\s*0*(\d+)/i.exec(name);
  return match ? match[1] || "0" : null;
}

export function regionOf(code: number | string): Region {
  const n = Number(code);
  if (n >= 200 && n < 300) return "DF";
  if (n >= 300 && n < 400) return "TO";
  if (n < 100) return "GO";
  return "Outros";
}

export function storeLabels(code: string, name: string) {
  const paren = /\(([^)]+)\)/.exec(name)?.[1];
  const zvc = /-ZVC\s+([A-ZÀ-Ú]+)/i.exec(name)?.[1];
  const sub = paren ?? (zvc ? `ZVC ${zvc}` : "");
  return { label: `LJ ${code.padStart(2, "0")}`, sub: sub.trim() };
}

export const normalize = (text: string | null | undefined) => (text ?? "").trim().toUpperCase().replace(/\s+/g, " ");
export const cleanBrand = (brand: string | null | undefined) => normalize(brand).replace(/\s*\([^)]*\)\s*/g, " ").trim() || "SEM MARCA";

/** Forma de pagamento agrupada em perfis de cliente. */
export function paymentGroup(payment: string | null | undefined): string {
  const p = normalize(payment);
  if (!p) return "Outros";
  if (/CARNE|CREDITO INTERNO|CREDIARIO|BOLETO|CHEQUE/.test(p)) return "Crediário / boleto";
  if (/PIX|DINHEIRO|ESPECIE/.test(p)) return "PIX / dinheiro";
  if (/ELETRON|DEBITO|MAESTRO|REDESHOP/.test(p)) return "Cartão de débito";
  if (/CARTAO|CREDITO|VISA|MASTER|REDECARD|ELO|HIPER|AMEX|DINERS|CIELO|GETNET|STONE|PARCELADO/.test(p)) return "Cartão de crédito";
  return "Outros";
}
