/**
 * Devolução por Pix: a empresa pediu a chave e o cliente mandou. Na transferência, o cliente recebe a confirmação
 * de que a chave chegou, no lugar do aviso genérico de transferência. Sem banco: testável.
 */

const ASKS_KEY = /\bchave\s+(?:do\s+|de\s+)?pix\b/i;
const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
const RANDOM_KEY = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
/** Telefone, CPF ou CNPJ, com ou sem pontuação (10 a 14 dígitos). */
const NUMERIC = /\+?\d[\d.\-/() ]{8,20}\d/g;

/** O texto traz algo no formato de uma chave Pix (e-mail, telefone, CPF, CNPJ ou chave aleatória). */
export function hasPixKey(text: string) {
  if (EMAIL.test(text) || RANDOM_KEY.test(text)) return true;
  return (text.match(NUMERIC) ?? []).some((value) => {
    const digits = value.replace(/\D/g, "").length;
    return digits >= 10 && digits <= 14;
  });
}

/** Mensagens em ordem: a empresa pediu a chave Pix e, depois disso, o cliente mandou uma. */
export function receivedPixKey(messages: { fromCustomer: boolean; text: string }[]) {
  const asked = messages.findIndex((message) => !message.fromCustomer && ASKS_KEY.test(message.text));
  return asked >= 0 && messages.slice(asked + 1).some((message) => message.fromCustomer && hasPixKey(message.text));
}

/** Usada quando a IA transfere sem escrever nada. */
export const PIX_KEY_RECEIVED = "Recebi a sua chave Pix, obrigada! Já passei para a nossa equipe conferir e seguir com a devolução. Qualquer novidade a gente te avisa por aqui.";
