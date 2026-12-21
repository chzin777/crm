import { plain } from "@/lib/ai/installments";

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

/** Quem responde pode não ser o dono do cadastro: sem nome, pedido ou valor. */
export const DENIAL_REPLY = "Peço desculpas pelo incômodo! Enviamos a pesquisa porque este número de telefone está ligado a uma compra no nosso cadastro. Já pausei as pesquisas para você e nossa equipe vai conferir o que aconteceu.\n\nPara agilizar, pode me informar o seu CPF? Assim verificamos se existe alguma compra no seu nome.";
export const DENIAL_CPF_REPLY = "Obrigado! Já deixei a informação com a nossa equipe, que vai conferir o cadastro e te responder por aqui.";

/** Nota interna com o resultado da busca pelo CPF que o cliente informou. */
export function cpfCheckNote(input: { masked: string; samePerson: boolean; names: string[]; orders: string[]; surveyOrder: string | null }) {
  const orders = input.orders.length ? `${input.orders.length} pedido(s) no VMSet: ${input.orders.slice(0, 5).join(", ")}${input.orders.length > 5 ? "..." : ""}` : "nenhuma compra no VMSet";
  if (input.samePerson) return `Conferência por CPF (${input.masked}): é o mesmo CPF do cadastro que recebeu a pesquisa, com ${orders}. Confira o pedido${input.surveyOrder ? ` ${input.surveyOrder}` : ""} com a loja.`;
  const owner = input.names.length ? `está no cadastro de ${input.names.join(", ")}, com ${orders}` : "não tem cadastro nem compra no VMSet";
  return `Conferência por CPF (${input.masked}): é diferente do CPF do cadastro que recebeu a pesquisa e ${owner}. O telefone provavelmente está no cadastro errado${input.surveyOrder ? ` (pedido ${input.surveyOrder})` : ""}.`;
}
