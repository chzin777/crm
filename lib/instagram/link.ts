import "server-only";
import { prisma } from "@/lib/prisma";
import { INSTAGRAM_PREFIX } from "@/lib/chat/phone";

/** Cadastro criado só para o direct (antes de ligar a um cliente do CRM). */
export const isInstagramOnly = (sourceKey: string) => sourceKey.startsWith("instagram:");

/** Leva os directs da pessoa para o cadastro do cliente e grava nele o @ e o id do Instagram. */
export async function moveDirectsTo(personPhone: string, contactId: string, handle: string | null) {
  const personId = personPhone.slice(INSTAGRAM_PREFIX.length);
  const target = await prisma.contact.findUnique({ where: { id: contactId }, select: { instagram: true } });
  if (!target) return 0;
  const [moved] = await prisma.$transaction([
    prisma.chatConversation.updateMany({ where: { phone: personPhone, contactId: { not: contactId } }, data: { contactId } }),
    prisma.contact.update({ where: { id: contactId }, data: { instagramId: personId, ...(target.instagram || !handle ? {} : { instagram: handle.toLowerCase() }) } }),
  ]);
  return moved.count;
}

/**
 * Cliente do CRM que é esta pessoa: o que já recebeu o id dela ou, sem isso, o único cadastro com o mesmo @.
 * Com dois cadastros no mesmo @ não liga sozinho: a equipe escolhe.
 */
export async function linkedContactFor(personId: string, username: string | null | undefined) {
  const byId = await prisma.contact.findFirst({ where: { instagramId: personId, NOT: { sourceKey: { startsWith: "instagram:" } } }, select: { id: true } });
  if (byId || !username) return byId;
  const matches = await prisma.contact.findMany({ where: { instagram: username.toLowerCase(), NOT: { sourceKey: { startsWith: "instagram:" } } }, select: { id: true }, take: 2 });
  return matches.length === 1 ? matches[0] : null;
}

/** @ digitado na ficha de um cliente: directs dessa pessoa que ainda estão num cadastro só do Instagram passam para ele. */
export async function attachDirectsByHandle(contactId: string, handle: string) {
  const rows = await prisma.chatConversation.findMany({ where: { channel: "instagram", channelHandle: { equals: handle, mode: "insensitive" } }, select: { phone: true, contact: { select: { sourceKey: true } } }, distinct: ["phone"] });
  const phones = rows.filter((row) => isInstagramOnly(row.contact.sourceKey)).map((row) => row.phone);
  // Só liga quando o @ é de uma pessoa só no Instagram (o @ não se repete, mas a conferência é barata).
  if (phones.length !== 1) return 0;
  return moveDirectsTo(phones[0], contactId, handle);
}
