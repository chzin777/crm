import { NextResponse } from "next/server";
import { applyResendEvent, verifyResendWebhook } from "@/lib/email-marketing/server";

/**
 * Webhook do Resend (entregue, aberto, clicado, bounce, spam): atualiza o funil das campanhas de e-mail.
 * Assinatura verificada com RESEND_WEBHOOK_SECRET (svix). Público no middleware.
 */
export async function POST(request: Request) {
  const payload = await request.text();
  let event: { type: string; created_at?: string; data?: { email_id?: string; created_at?: string; bounce?: { message?: string }; failed?: { reason?: string } } };
  try {
    event = verifyResendWebhook(payload, request.headers) as typeof event;
  } catch (error) {
    console.warn("[webhooks/resend] assinatura inválida:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Assinatura inválida." }, { status: 401 });
  }
  const emailId = event.data?.email_id;
  if (!emailId || !event.type?.startsWith("email.")) return NextResponse.json({ ok: true, ignored: true });
  try {
    const at = new Date(event.created_at ?? event.data?.created_at ?? Date.now());
    const detail = event.data?.bounce?.message ?? event.data?.failed?.reason;
    const applied = await applyResendEvent(event.type, emailId, Number.isNaN(at.getTime()) ? new Date() : at, detail);
    return NextResponse.json({ ok: true, applied });
  } catch (error) {
    console.error("[webhooks/resend] evento:", error);
    return NextResponse.json({ error: "Falha ao registrar o evento." }, { status: 500 });
  }
}
