import { isValidCpf, plain } from "@/lib/ai/installments";

/**
 * Cliente que recebeu a pesquisa pós-compra e diz que não comprou (regras puras).
 * Só vale para quem recebeu a pesquisa há poucos dias: "não comprei" solto é conversa normal de venda.
 */
export const DENIAL_SURVEY_DAYS = 7;

const DENIALS = [
  /\b(?:nao|nunca|jamais) (?:comprei|compramos|fiz (?:nenhuma |essa |esta |uma |a )?compras?|efetuei (?:nenhuma |essa |esta )?compra)\b/,
  /\bnao (?:reconheco|lembro d[ae]|fui eu que (?:fiz|comprei))\b.*\bcompra\b|\bnao fui eu (?:que |quem )?(?:comprou|comprei)\b/,
  /\bcompra (?:nao (?:e|foi) minha|que (?:eu )?nao fiz)\b/,
  /\b(?:numero|pessoa|contato|telefone) errad[oa]\b/,
  /\bnao sou (?:cliente|ess[ae] pessoa)\b/,
];
/** "Ainda não comprei", "não comprei outro": cliente em negociação, não quem nega a compra. */
const NOT_DENIAL = /\bainda nao (?:comprei|fiz)\b|\bnao (?:comprei|fiz)(?: \w+)? ainda\b|\bnao comprei (?:outr[oa]s?|mais)\b/;

export function deniesPurchase(text: string) {
  const clean = plain(text).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  return !!clean && !NOT_DENIAL.test(clean) && DENIALS.some((pattern) => pattern.test(clean));
}

/** Mesmo número com ou sem 55 e com ou sem o 9º dígito: DDD + 8 últimos. */
export function denialKey(phone: string) {
  const digits = phone.replace(/\D/g, "");
  const local = digits.startsWith("55") && digits.length >= 12 ? digits.slice(2) : digits;
  return `purchase-denial:${local.slice(0, 2)}${local.slice(-8)}`;
}

/** Quem responde pode não ser o dono do cadastro: sem nome, pedido ou valor, e sem pedir nenhum dado pessoal. */
export const DENIAL_REPLY = "Peço desculpas pelo incômodo! Este número de telefone está no nosso cadastro e por isso você recebeu a pesquisa. Já pausei esse envio para você, e nossa equipe vai conferir e corrigir o cadastro. Não precisa fazer mais nada.";

/** Garantia de compra antes da pesquisa: CPF válido no cadastro e o pedido no VMSet nesse mesmo cadastro. null = pode enviar. */
export function surveyBlockReason(input: { cpf: string | null; hasSale: boolean }) {
  if (!input.cpf || !isValidCpf(input.cpf)) return "Cadastro sem CPF válido: compra não confirmada, nada enviado";
  if (!input.hasSale) return "Compra não encontrada no VMSet para o CPF do cadastro: nada enviado";
  return null;
}
