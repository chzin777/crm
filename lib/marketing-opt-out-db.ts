import "server-only";
import { prisma } from "@/lib/prisma";
import { phoneVariants } from "@/lib/chat/phone";
import { DECEASED_REASON_PREFIX, optOutKeys, type OptOutCommand } from "@/lib/marketing-opt-out";

/** Marca (ou desmarca) todos os cadastros do telefone; o cadastro tem números repetidos. */
export async function applyOptOutCommand(phone: string, command: OptOutCommand, reason: string) {
  const variants = phoneVariants(phone);
  // REATIVAR/VOLTAR de um familiar no mesmo número nunca reativa cadastro marcado como falecido.
  const where = command === "opt_in"
    ? { phone: { in: variants }, NOT: { marketingOptOutReason: { startsWith: DECEASED_REASON_PREFIX } } }
    : { phone: { in: variants } };
  const result = await prisma.contact.updateMany({
    where,
    data: command === "opt_out"
      ? { marketingOptOut: true, marketingOptOutAt: new Date(), marketingOptOutReason: reason.slice(0, 200) }
      : { marketingOptOut: false, marketingOptOutAt: null, marketingOptOutReason: null },
  });
  // LGPD: SAIR/PARAR interrompe na hora qualquer automação ativa desses cadastros.
  if (command === "opt_out") await cancelAutomationsForPhone(phone);
  return result.count;
}

async function cancelAutomationsForPhone(phone: string) {
  try {
    const { cancelAutomationsForContacts, contactIdsForPhone } = await import("@/lib/automations/engine-db");
    await cancelAutomationsForContacts(await contactIdsForPhone(phone));
  } catch (error) {
    console.error("[automacoes] cancelar por opt-out:", error);
  }
}

/** Ids e telefones que não recebem campanha: quem pediu para sair e números sem WhatsApp (erro 131026 da Meta). */
export async function loadOptOutKeys() {
  const rows = await prisma.contact.findMany({ where: { OR: [{ marketingOptOut: true }, { invalidWhatsApp: true }] }, select: { id: true, phone: true } });
  return optOutKeys(rows);
}
