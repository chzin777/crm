import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { chatError, conversationNotFound, findScopedConversation, requireChatActor } from "@/lib/chat/access";
import { addAudit } from "@/lib/chat/conversation";
import { notifyChatChange } from "@/lib/chat/events";
import { isInstagramAddress } from "@/lib/chat/phone";
import { moveDirectsTo } from "@/lib/instagram/link";

type Context = { params: Promise<{ id: string }> };
const body = z.object({ contactId: z.string().trim().min(1).max(100) });

const digitsOf = (value: string) => value.replace(/\D/g, "");
/** Final do telefone, para a equipe conferir sem ver o número todo. */
const phoneHint = (phone: string | null) => (phone && digitsOf(phone).length >= 4 ? `final ${digitsOf(phone).slice(-4)}` : null);

/** Busca o cliente do CRM (nome, telefone ou CPF) para ligar ao direct. Cadastros só do Instagram ficam de fora. */
export async function GET(request: Request, context: Context) {
  const guard = await requireChatActor("chat.assume");
  if (guard.response) return guard.response;
  const { id } = await context.params;
  const conversation = await findScopedConversation(guard.actor, id);
  if (!conversation) return conversationNotFound();
  const term = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 80);
  if (term.length < 3) return NextResponse.json({ items: [] });
  const digits = digitsOf(term);
  const byNumber = /^[\d\s()+.\-]+$/.test(term) && digits.length >= 4;
  const where: Prisma.ContactWhereInput = {
    id: { not: conversation.contactId },
    NOT: { sourceKey: { startsWith: "instagram:" } },
    ...(byNumber
      ? { OR: [{ phoneDigits: { contains: digits.replace(/^55(?=\d{10,11}$)/, "") } }, { cpfDigits: { startsWith: digits } }] }
      : { AND: term.split(/\s+/).filter(Boolean).slice(0, 5).map((word) => ({ name: { contains: word, mode: "insensitive" as const } })) }),
  };
  const rows = await prisma.contact.findMany({ where, select: { id: true, name: true, phone: true, city: true, cpf: true, instagram: true }, orderBy: [{ purchases: "desc" }, { name: "asc" }], take: 8 });
  return NextResponse.json({
    items: rows.map((row) => ({ id: row.id, name: row.name, phone: phoneHint(row.phone), city: row.city, hasCpf: !!row.cpf, instagram: row.instagram })),
  });
}

/** Liga o direct a um cliente do CRM: as conversas da pessoa passam para o cadastro dele, que ganha o @. */
export async function POST(request: Request, context: Context) {
  const guard = await requireChatActor("chat.assume");
  if (guard.response) return guard.response;
  const { id } = await context.params;
  const conversation = await findScopedConversation(guard.actor, id);
  if (!conversation) return conversationNotFound();
  if (!isInstagramAddress(conversation.phone)) return chatError("Só conversas do Instagram são ligadas a um cliente por aqui.", 400);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return chatError("Escolha o cliente.", 400);
  const target = await prisma.contact.findUnique({ where: { id: parsed.data.contactId }, select: { id: true, name: true } });
  if (!target) return chatError("Cliente não encontrado.", 404);
  if (target.id === conversation.contactId) return NextResponse.json({ ok: true, name: target.name });

  await moveDirectsTo(conversation.phone, target.id, conversation.channelHandle);
  await addAudit({ userId: guard.actor.id, action: "contact.link_instagram", targetId: target.id, before: { contactId: conversation.contactId }, after: { contactId: target.id, conversationId: id } });
  notifyChatChange();
  return NextResponse.json({ ok: true, name: target.name });
}
