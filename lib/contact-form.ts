/**
 * Ficha do cliente no /chat ("Dados do cliente"): máscara e validação de CPF e normalização da data de nascimento.
 * Puro (usado na tela, na API e nos testes).
 */
import { parseBirthDate } from "@/lib/birthday";
import { isValidCpf } from "@/lib/ai/installments";

export { isValidCpf };

export const onlyDigits = (value: string | null | undefined) => (value ?? "").replace(/\D/g, "");

/** Máscara progressiva enquanto digita ou cola: "12345678909" vira "123.456.789-09" (no máximo 11 números). */
export function maskCpf(value: string) {
  const digits = onlyDigits(value).slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

/** Problema do CPF digitado (null = ok ou vazio). */
export function cpfProblem(value: string) {
  const digits = onlyDigits(value);
  if (!digits) return null;
  if (digits.length !== 11) return "CPF deve ter 11 números.";
  if (!isValidCpf(digits)) return "CPF inválido: confira os números.";
  return null;
}

const pad = (value: number) => String(value).padStart(2, "0");

/**
 * Data de nascimento em dd/mm/aaaa para a tela. O VMSet grava no formato do JavaScript
 * ("Fri Apr 01 1994 00:00:00 GMT+0000 ..."), longo demais para o campo: aqui vira "01/04/1994".
 */
export function displayBirthDate(value: string | null | undefined) {
  const parts = parseBirthDate(value);
  return parts ? `${pad(parts.day)}/${pad(parts.month)}/${parts.year}` : (value ?? "").trim();
}

/** Data digitada (dd/mm/aaaa, ddmmaaaa ou aaaa-mm-dd) em dd/mm/aaaa; null quando inválida. */
export function normalizeBirthInput(value: string) {
  const text = value.trim();
  const compact = /^(\d{2})(\d{2})(\d{4})$/.exec(text);
  const parts = parseBirthDate(compact ? `${compact[1]}/${compact[2]}/${compact[3]}` : text.replace(/[.-](?=\d{2}[.-]\d{4})/, "/").replace(/(\d{2}\/\d{2})[.-](\d{4})/, "$1/$2"));
  if (!parts) return null;
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  if (date.getUTCMonth() !== parts.month - 1 || date > new Date()) return null;
  return `${pad(parts.day)}/${pad(parts.month)}/${parts.year}`;
}
