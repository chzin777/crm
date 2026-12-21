import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { extractCpf, maskCpf } from "@/lib/ai/installments";
import { addSystemMessage } from "@/lib/chat/conversation";
import { phoneVariants } from "@/lib/chat/phone";
import { cpfCheckNote, denialKey, deniesPurchase, DENIAL_SURVEY_DAYS } from "@/lib/purchase-denial";

/** Negativa de compra por número; `resolvedAt` = equipe conferiu e as pesquisas voltam. */
export type PurchaseDenial = {
  contactId: string;
  conversationId: string;
  text: string;
  orderKey: string | null;
  at: string;
  /** A IA já pediu desculpas e o CPF. */
  repliedAt?: string;
  checkedCpf?: string;
  resolvedAt?: string;
  resolvedBy?: string;
};

const save = (phone: string, value: PurchaseDenial) => {
  const json = value as unknown as Prisma.InputJsonValue;
  return prisma.crmWorkspaceData.upsert({ where: { key: denialKey(phone) }, create: { key: denialKey(phone), value: json }, update: { value: json } });
};

/** Negativa em aberto do número: enquanto existir, nenhuma pesquisa pós-compra sai para ele. */
export async function openPurchaseDenial(phone: string): Promise<PurchaseDenial | null> {
  const row = await prisma.crmWorkspaceData.findUnique({ where: { key: denialKey(phone) }, select: { value: true } });
  const value = row?.value as unknown as PurchaseDenial | undefined;
  return value && !value.resolvedAt ? value : null;
}

type Conversation = { id: string; contactId: string; phone: string };

/** Pedidos de venda (loja-número) dos cadastros informados, no espelho do VMSet. */
async function ordersOf(sourceKeys: string[]) {
  if (!sourceKeys.length) return [];
  const rows = await prisma.vmsetSale.findMany({ where: { sourceKey: { in: sourceKeys }, type: "Venda" }, distinct: ["store", "orderNumber"], orderBy: { orderDate: "desc" }, take: 50, select: { store: true, orderNumber: true } });
  return rows.map((row) => `${row.store ?? "?"}-${row.orderNumber ?? "?"}`);
}

/**
 * Mensagem do cliente: registra a negativa da compra (pausa as pesquisas) ou, com negativa em aberto, confere o CPF
 * informado no VMSet e deixa o resultado para a equipe. "cpf" = CPF conferido agora.
 */
export async function trackPurchaseDenial(conversation: Conversation, text: string): Promise<"denied" | "cpf" | null> {
  const denies = deniesPurchase(text);
  const document = extractCpf(text);
  if (!denies && !document?.valid) return null;
  let denial = await openPurchaseDenial(conversation.phone);
  let created = false;
  if (!denial && denies) {
    const survey = await prisma.npsFeedback.findFirst({
      where: { phone: { in: phoneVariants(conversation.phone) }, source: "automacao", createdAt: { gte: new Date(Date.now() - DENIAL_SURVEY_DAYS * 86_400_000) } },
      orderBy: { createdAt: "desc" },
      select: { contactId: true, orderKey: true },
    });
    if (!survey) return null;
    denial = { contactId: survey.contactId, conversationId: conversation.id, text: text.trim().slice(0, 300), orderKey: survey.orderKey, at: new Date().toISOString() };
    await save(conversation.phone, denial);
    await addSystemMessage(conversation.id, `Cliente não reconhece a compra${survey.orderKey ? ` (pedido ${survey.orderKey})` : ""}. Pesquisas pós-compra pausadas para este número até a equipe conferir o cadastro.`);
    created = true;
  }
  if (!denial) return null;
  if (!document?.valid || denial.checkedCpf === document.cpf) return created ? "denied" : null;

  const [owner, matches] = await Promise.all([
    prisma.contact.findUnique({ where: { id: denial.contactId }, select: { cpfDigits: true } }),
    prisma.contact.findMany({ where: { cpfDigits: document.cpf }, select: { name: true, sourceKey: true }, take: 10 }),
  ]);
  const orders = await ordersOf(matches.map((item) => item.sourceKey));
  await addSystemMessage(conversation.id, cpfCheckNote({ masked: maskCpf(document.cpf), samePerson: owner?.cpfDigits === document.cpf, names: [...new Set(matches.map((item) => item.name))].slice(0, 3), orders, surveyOrder: denial.orderKey }));
  await save(conversation.phone, { ...denial, checkedCpf: document.cpf });
  return created ? "denied" : "cpf";
}

/** Vez da IA responder à negativa: uma única vez por negativa. */
export async function claimDenialReply(phone: string, pendingText: string) {
  if (!deniesPurchase(pendingText)) return false;
  const denial = await openPurchaseDenial(phone);
  if (!denial || denial.repliedAt) return false;
  await save(phone, { ...denial, repliedAt: new Date().toISOString() });
  return true;
}

/** Equipe conferiu o cadastro: as pesquisas voltam para o número. */
export async function resolvePurchaseDenial(phone: string, userName: string) {
  const denial = await openPurchaseDenial(phone);
  if (!denial) return false;
  await save(phone, { ...denial, resolvedAt: new Date().toISOString(), resolvedBy: userName });
  return true;
}
