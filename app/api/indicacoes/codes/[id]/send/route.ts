import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { referralErrorResponse, requireReferrals } from "@/lib/referrals/api";
import { isWindowOpen } from "@/lib/chat/conversation";
import { sendAutomaticMessage } from "@/lib/chat/outbound";

type Context = { params: Promise<{ id: string }> };
const body = z.object({ message: z.string().trim().min(10).max(1000) });

/** Envia o link ao indicador na conversa aberta do CRM (só com a janela de 24 h aberta; fora dela, use o botão do WhatsApp). */
export async function POST(request: Request, context: Context) {
  const guard = await requireReferrals();
  if (guard.response) return guard.response;
  const { id } = await context.params;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Mensagem inválida." }, { status: 400 });
  try {
    const code = await prisma.referralCode.findUnique({ where: { id } });
    if (!code) return Response.json({ error: "Link não encontrado." }, { status: 404 });
    if (!parsed.data.message.includes(code.code)) return Response.json({ error: "A mensagem precisa conter o link de indicação." }, { status: 400 });
    const contact = await prisma.contact.findUnique({ where: { id: code.referrerContactId }, select: { id: true, phone: true } });
    if (!contact?.phone) return Response.json({ error: "Cliente sem telefone." }, { status: 400 });
    const conversation = await prisma.chatConversation.findUnique({ where: { openKey: contact.id }, select: { id: true, phone: true, lastInboundAt: true } });
    if (!conversation || !isWindowOpen(conversation.lastInboundAt)) return Response.json({ error: "Sem conversa aberta na janela de 24 h: envie pelo botão do WhatsApp." }, { status: 409 });
    await sendAutomaticMessage({ id: conversation.id, phone: conversation.phone }, parsed.data.message, undefined, undefined, guard.user.name || "Indicação Premiada");
    return Response.json({ ok: true, conversationId: conversation.id });
  } catch (error) {
    return referralErrorResponse(error, "enviar link");
  }
}
