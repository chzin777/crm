import "server-only";
import { prisma } from "@/lib/prisma";
import { phoneVariants } from "@/lib/chat/phone";

/**
 * Números bloqueados no atendimento (ChatBlockedNumber, guardados como o WhatsApp manda: 55 + DDD + número) em
 * todas as formas de dígitos do cadastro de contatos (com/sem 55, com/sem 9º dígito) → número guardado.
 */
export async function blockedDigitVariants() {
  const rows = await prisma.chatBlockedNumber.findMany({ select: { phone: true } });
  const map = new Map<string, string>();
  for (const { phone } of rows) {
    for (const variant of phoneVariants(phone)) {
      const digits = variant.replace(/\D/g, "");
      if (digits) map.set(digits, phone);
    }
  }
  return map;
}

/** Telefone do cadastro no formato do bloqueio (55 + DDD + número). */
export function blockPhoneFromContact(phone: string) {
  const digits = phone.replace(/\D/g, "");
  return digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
}
