import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { addSystemMessage } from "@/lib/chat/conversation";
import { phoneVariants } from "@/lib/chat/phone";
import { denialKey, deniesPurchase, DENIAL_SURVEY_DAYS, surveyBlockReason } from "@/lib/purchase-denial";

/** Negativa de compra por número; `resolvedAt` = equipe conferiu e as pesquisas voltam. */
export type PurchaseDenial = {
  contactId: string;
  conversationId: string;
  text: string;
  orderKey: string | null;
  at: string;
  /** A IA já pediu desculpas. */
  repliedAt?: string;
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

/** Cliente que recebeu a pesquisa e nega a compra: pausa as pesquisas do número e avisa a equipe. */
export async function trackPurchaseDenial(conversation: Conversation, text: string) {
  if (!deniesPurchase(text) || await openPurchaseDenial(conversation.phone)) return;
  const survey = await prisma.npsFeedback.findFirst({
    where: { phone: { in: phoneVariants(conversation.phone) }, source: "automacao", createdAt: { gte: new Date(Date.now() - DENIAL_SURVEY_DAYS * 86_400_000) } },
    orderBy: { createdAt: "desc" },
    select: { contactId: true, orderKey: true },
  });
  if (!survey) return;
  await save(conversation.phone, { contactId: survey.contactId, conversationId: conversation.id, text: text.trim().slice(0, 300), orderKey: survey.orderKey, at: new Date().toISOString() });
  await addSystemMessage(conversation.id, `Cliente não reconhece a compra${survey.orderKey ? ` (pedido ${survey.orderKey})` : ""}. Pesquisas pós-compra pausadas para este número até a equipe conferir o cadastro.`);
}

/** Confere o CPF e a compra no VMSet antes da pesquisa pós-compra. Devolve o motivo quando não pode enviar. */
export async function purchaseSurveyBlock(contactId: string, store: string, orderNumber: string) {
  const contact = await prisma.contact.findUnique({ where: { id: contactId }, select: { cpfDigits: true, sourceKey: true } });
  const sale = contact && await prisma.vmsetSale.findFirst({
    where: { sourceKey: contact.sourceKey, type: "Venda", ...(orderNumber ? { orderNumber, ...(store ? { store } : {}) } : {}) },
    select: { key: true },
  });
  return surveyBlockReason({ cpf: contact?.cpfDigits ?? null, hasSale: !!sale });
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
