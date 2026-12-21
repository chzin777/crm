import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { chatError, conversationNotFound, findScopedConversation, requireChatActor } from "@/lib/chat/access";
import { addAudit } from "@/lib/chat/conversation";
import { startOfBrazilDay } from "@/lib/chat/format";
import { attachDirectsByHandle } from "@/lib/instagram/link";
import { INSTAGRAM_HANDLE_ERROR, normalizeInstagramHandle } from "@/lib/instagram/handle";
import { cpfProblem, displayBirthDate, normalizeBirthInput, onlyDigits } from "@/lib/contact-form";

type Context = { params: Promise<{ id: string }> };

const NOTES_LIMIT = 50;
const noteFields = { id: true, text: true, authorName: true, createdAt: true } as const;
const noteBody = z.object({ text: z.string().trim().min(1).max(1000) });

const ORIGINS: Record<string, string> = {
  cpf: "Importação ERP",
  email: "Importação ERP",
  phone: "Importação ERP",
  whatsapp: "WhatsApp Cloud API",
  instagram: "Instagram",
  ecommerce: "E-commerce",
  manual: "Cadastro manual",
};

const originLabel = (sourceKey: string) => ORIGINS[sourceKey.split(":")[0]] ?? "Não identificada";

export async function GET(_request: Request, context: Context) {
  const guard = await requireChatActor();
  if (guard.response) return guard.response;
  const { id } = await context.params;
  const conversation = await findScopedConversation(guard.actor, id);
  if (!conversation) return conversationNotFound();

  const { contactId } = conversation;
  const [contact, messageCount, conversationCount, firstToday] = await Promise.all([
    prisma.contact.findUnique({
      where: { id: contactId },
      select: {
        name: true,
        email: true,
        birthDate: true,
        city: true,
        cpf: true,
        instagram: true,
        avatarUrl: true,
        createdAt: true,
        sourceKey: true,
        notes: { orderBy: { createdAt: "desc" }, take: NOTES_LIMIT, select: noteFields },
      },
    }),
    prisma.chatMessage.count({ where: { internal: false, conversation: { contactId } } }),
    prisma.chatConversation.count({ where: { contactId } }),
    prisma.chatMessage.findFirst({
      where: { internal: false, createdAt: { gte: startOfBrazilDay() }, conversation: { contactId } },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true },
    }),
  ]);
  if (!contact) return conversationNotFound();

  const { sourceKey, ...profile } = contact;
  return NextResponse.json({ ...profile, origin: originLabel(sourceKey), messageCount, conversationCount, firstMessageToday: firstToday?.createdAt ?? null });
}

export async function POST(request: Request, context: Context) {
  const guard = await requireChatActor("chat.assume");
  if (guard.response) return guard.response;
  const { id } = await context.params;
  const conversation = await findScopedConversation(guard.actor, id);
  if (!conversation) return conversationNotFound();

  const parsed = noteBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return chatError("Escreva a nota com até 1000 caracteres.", 400);

  const note = await prisma.contactNote.create({
    data: { contactId: conversation.contactId, authorId: guard.actor.id, authorName: guard.actor.name, text: parsed.data.text },
    select: noteFields,
  });
  await addAudit({ userId: guard.actor.id, action: "contact.note", targetId: conversation.contactId, after: { noteId: note.id } });
  return NextResponse.json(note, { status: 201 });
}

const contactBody = z.object({
  name: z.string({ message: "Informe o nome." }).trim().min(1, "Informe o nome.").max(200, "Nome com no máximo 200 letras."),
  cpf: z.string().trim().max(20, "CPF deve ter 11 números.").default(""),
  email: z.string().trim().max(200, "E-mail muito longo.").default(""),
  birthDate: z.string().trim().max(80).default(""),
  city: z.string().trim().max(120, "Cidade com no máximo 120 letras.").default(""),
  /** Ausente = não mexe no Instagram. */
  instagram: z.string().trim().max(120).optional(),
  /** O operador já viu o aviso de CPF em outro cadastro e quer salvar mesmo assim. */
  confirmDuplicate: z.boolean().optional(),
});
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Cadastro editável no "Dados do cliente" do /chat (nome, CPF, e-mail, nascimento e cidade).
 * Só valida o campo que mudou: dado legado do ERP (e-mail "NAO@TEM", nascimento no formato do JavaScript)
 * nunca impede salvar o CPF. CPF com ou sem máscara vira só dígitos; CPF já usado em outro cadastro pede confirmação.
 */
export async function PATCH(request: Request, context: Context) {
  const guard = await requireChatActor("chat.assume");
  if (guard.response) return guard.response;
  const { id } = await context.params;
  const conversation = await findScopedConversation(guard.actor, id);
  if (!conversation) return conversationNotFound();

  const parsed = contactBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return chatError(parsed.error.issues[0]?.message ?? "Revise os dados do cliente.", 400);
  const values = parsed.data;
  const before = await prisma.contact.findUnique({ where: { id: conversation.contactId }, select: { name: true, cpf: true, email: true, birthDate: true, city: true, instagram: true } });
  if (!before) return conversationNotFound();

  const cpf = onlyDigits(values.cpf);
  const cpfChanged = cpf !== onlyDigits(before.cpf);
  if (cpfChanged) {
    const problem = cpfProblem(cpf);
    if (problem) return chatError(problem, 400);
  }
  const emailChanged = values.email.toLowerCase() !== (before.email ?? "").trim().toLowerCase();
  if (emailChanged && values.email && !EMAIL.test(values.email)) return chatError("E-mail inválido: confira o endereço (ex.: cliente@email.com).", 400);
  const birthChanged = values.birthDate !== displayBirthDate(before.birthDate);
  let birthDate = before.birthDate;
  if (birthChanged) {
    if (!values.birthDate) birthDate = null;
    else {
      const normalized = normalizeBirthInput(values.birthDate);
      if (!normalized) return chatError("Data de nascimento inválida: use dd/mm/aaaa.", 400);
      birthDate = normalized;
    }
  }

  const instagram = values.instagram === undefined ? undefined : normalizeInstagramHandle(values.instagram);
  if (instagram === null) return chatError(INSTAGRAM_HANDLE_ERROR, 400);
  const instagramChanged = instagram !== undefined && instagram !== (before.instagram ?? "");

  if (cpfChanged && cpf && !values.confirmDuplicate) {
    const others = await prisma.contact.findMany({ where: { cpfDigits: cpf, id: { not: conversation.contactId } }, select: { name: true }, take: 3 });
    if (others.length) {
      const names = [...new Set(others.map((item) => item.name))].join(", ");
      return NextResponse.json({ error: `Este CPF já está no cadastro de ${names}. Confira se é a mesma pessoa antes de salvar.`, code: "cpf_duplicado", others: others.map((item) => item.name) }, { status: 409 });
    }
  }

  const after = {
    name: values.name,
    cpf: cpf || null,
    email: emailChanged ? values.email || null : before.email,
    birthDate,
    city: values.city || null,
    ...(instagramChanged ? { instagram: instagram || null } : {}),
  };
  await prisma.contact.update({ where: { id: conversation.contactId }, data: after });
  if (instagramChanged && instagram) await attachDirectsByHandle(conversation.contactId, instagram);
  await addAudit({ userId: guard.actor.id, action: "contact.update", targetId: conversation.contactId, before, after });
  return NextResponse.json(after);
}
