/**
 * Busca de conversas do /chat: normalização do termo (sem acento, maiúsculas ou espaços extras) e variações do
 * telefone. Parte pura, usada pela consulta no banco (lib/chat/search-db.ts) e pelos testes.
 */

const ACCENTED = "áàâãäéèêëíìîïóòôõöúùûüçñ";
const PLAIN = "aaaaaeeeeiiiiooooouuuucn";
/** Mesmas letras da função translate() da consulta SQL, para o termo e o nome ficarem iguais. */
export const SQL_ACCENTED = ACCENTED;
export const SQL_PLAIN = PLAIN;

/** "  JOÃO  Gonçalves " → "joao goncalves". */
export function normalizeSearchText(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** CPF mascarado para diferenciar homônimos na lista sem expor o número: ***.456.789-**. */
export function maskCpfDigits(digits: string | null | undefined) {
  const value = (digits ?? "").replace(/\D/g, "");
  return value.length === 11 ? `***.${value.slice(3, 6)}.${value.slice(6, 9)}-**` : null;
}

export type SearchToken = {
  /** Texto do token já normalizado (nome, etiqueta, assunto). */
  text: string;
  /** Variações só com dígitos para o telefone (sem DDI 55; com e sem o 9º dígito). */
  phones: string[];
  /** Número de OS/pedido do VMSet (só dígitos, 3 a 10). */
  order: string | null;
  /** Trecho do CPF (só dígitos, 6 a 11; aceita 123.456.789-00). */
  cpf: string | null;
};

const cpfPart = (digits: string) => (digits.length >= 6 && digits.length <= 11 ? digits : null);

/** Variações do telefone digitado: sem máscara/+55 e com/sem o 9º dígito do celular. */
export function phoneSearchVariants(token: string) {
  const digits = token.replace(/\D/g, "");
  if (digits.length < 3) return [];
  const local = digits.replace(/^55(?=\d{10,11}$)/, "");
  const variants = new Set([local]);
  if (local.length === 11 && local[2] === "9") variants.add(local.slice(0, 2) + local.slice(3));
  if (local.length === 10) variants.add(`${local.slice(0, 2)}9${local.slice(2)}`);
  return [...variants];
}

/** Termo da busca em tokens (todos precisam bater). Telefone com espaço ("62 99999-1771") vira um token só. */
export function parseSearch(search: string): SearchToken[] {
  const normalized = normalizeSearchText(search);
  if (!normalized) return [];
  if (/^[\d\s()+.-]+$/.test(normalized) && normalized.replace(/\D/g, "").length >= 3) {
    const digits = normalized.replace(/\D/g, "");
    return [{ text: digits, phones: phoneSearchVariants(digits), order: digits.length <= 10 ? digits : null, cpf: cpfPart(digits) }];
  }
  return normalized.split(" ").map((text) => {
    const onlyDigits = /^\d+$/.test(text);
    return {
      text,
      phones: onlyDigits ? phoneSearchVariants(text) : [],
      order: onlyDigits && text.length >= 3 && text.length <= 10 ? text : null,
      cpf: onlyDigits ? cpfPart(text) : null,
    };
  });
}
