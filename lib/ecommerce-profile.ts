import "server-only";
import { prisma } from "@/lib/prisma";
import { lookupInstallments } from "@/lib/ai/installments-db";
import { isValidCpf } from "@/lib/ai/installments";
import { phoneVariants } from "@/lib/chat/phone";
import { parseDay } from "@/lib/chat/customer-history";
import { segmentLabel } from "@/lib/rfvp";
import { creditStatus, type CreditStatus } from "@/lib/ecommerce-profile-credit";

export type EcommerceProfileInput = { cpf: string; email: string; phone: string; customerId: string };

const contactSelect = {
  id: true, sourceKey: true, name: true, cpfDigits: true, city: true, state: true, store: true, birthDate: true,
  purchases: true, totalSpent: true, lastPurchaseDate: true, tier: true, rfvpSegment: true,
  marketingOptOut: true, emailOptOut: true, ecommerceCustomerId: true,
} as const;

type MatchedBy = "cpf" | "account" | "email" | "phone";

/** Do dado mais seguro para o menos: CPF, conta da loja, e-mail e, por último, telefone. */
async function findContacts(input: EcommerceProfileInput) {
  const steps: [MatchedBy, object | null][] = [
    ["cpf", isValidCpf(input.cpf) ? { cpfDigits: input.cpf } : null],
    ["account", input.customerId ? { ecommerceCustomerId: input.customerId } : null],
    ["email", input.email ? { email: { in: [input.email, input.email.toUpperCase()] } } : null],
    ["phone", input.phone.length >= 10 ? { phone: { in: phoneVariants(input.phone) } } : null],
  ];
  for (const [matchedBy, where] of steps) {
    if (!where) continue;
    const contacts = await prisma.contact.findMany({ where, select: contactSelect, orderBy: [{ purchases: "desc" }, { updatedAt: "desc" }], take: 20 });
    if (contacts.length) return { matchedBy, contacts };
  }
  return null;
}

/** Recorrência (VMSet) e situação do crediário de quem pediu aviso na loja online. Sem cadastro no CRM devolve null. */
export async function loadEcommerceProfile(input: EcommerceProfileInput) {
  const found = await findContacts(input);
  const cpfs = new Set([...(isValidCpf(input.cpf) ? [input.cpf] : []), ...(found?.contacts ?? []).map((item) => item.cpfDigits ?? "").filter(isValidCpf)]);
  // E-mail ou telefone dividido pela família leva a mais de um CPF: não dá para dizer de quem são as compras nem as parcelas.
  const ambiguous = cpfs.size > 1;
  const cpf = cpfs.size === 1 ? [...cpfs][0] : null;
  const credit: CreditStatus = cpf ? creditStatus(await lookupInstallments(cpf)) : { status: ambiguous ? "ambiguous" : "unknown", lateInstallments: 0, daysLate: 0, openInstallments: 0 };
  if (!found) return cpf ? { matchedBy: "cpf" as const, contact: null, ambiguous, purchases: 0, totalSpent: 0, lastPurchase: null, credit, onTimePercent: null, conversationId: null } : null;

  const contact = found.contacts[0];
  const keys = [...new Set([...found.contacts.map((item) => item.sourceKey), ...(cpf ? [`cpf:${cpf}`, `cpf:${cpf.replace(/^0+/, "")}`] : [])])];
  const [sales, punctuality, conversation] = await Promise.all([
    ambiguous ? [] : prisma.$queryRaw<{ pedidos: number; total: number; ultima: string | null }[]>`
      SELECT COUNT(DISTINCT ("store", "orderNumber")) FILTER (WHERE "orderNumber" IS NOT NULL)::int AS pedidos, COALESCE(SUM("amount"), 0)::float8 AS total, to_char(max("orderDate"), 'YYYY-MM-DD') AS ultima
      FROM "VmsetSale" WHERE "sourceKey" = ANY(${keys}::text[]) AND "type" = 'Venda'`,
    cpf ? prisma.vmsetPunctuality.findFirst({ where: { cpf: { in: [cpf, cpf.replace(/^0+/, "")] } } }) : null,
    prisma.chatConversation.findFirst({ where: { contactId: { in: found.contacts.map((item) => item.id) } }, orderBy: { updatedAt: "desc" }, select: { id: true } }),
  ]);
  const sale = sales[0];
  return {
    matchedBy: found.matchedBy,
    ambiguous,
    contact: {
      id: contact.id, name: contact.name, city: contact.city, state: contact.state, store: contact.store, birthDate: parseDay(contact.birthDate),
      tier: contact.tier, segment: contact.rfvpSegment ? segmentLabel(contact.rfvpSegment) : null,
      marketingOptOut: found.contacts.some((item) => item.marketingOptOut), emailOptOut: found.contacts.some((item) => item.emailOptOut),
    },
    purchases: ambiguous ? 0 : Math.max(sale?.pedidos ?? 0, contact.purchases),
    totalSpent: ambiguous ? 0 : Math.max(sale?.total ?? 0, Number(contact.totalSpent)),
    lastPurchase: ambiguous ? null : sale?.ultima ?? parseDay(contact.lastPurchaseDate),
    credit,
    onTimePercent: punctuality?.due ? Math.round((punctuality.onTime / punctuality.due) * 100) : null,
    conversationId: conversation?.id ?? null,
  };
}
