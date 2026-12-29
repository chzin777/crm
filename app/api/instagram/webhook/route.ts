import { after } from "next/server";
import { forwardTargets, forwardWebhook } from "@/lib/instagram/forward";
import { parseWebhook } from "@/lib/instagram/payload";
import { applyEvents, enrichEvents, getAccount, validWebhookSignature, webhookVerifyToken } from "@/lib/instagram/server";
import { reportError } from "@/lib/monitoring/error-reporter";

/** Verificação da URL, feita pela Meta ao cadastrar o webhook. */
export async function GET(request: Request) {
  const search = new URL(request.url).searchParams;
  const expected = webhookVerifyToken();
  if (expected && search.get("hub.mode") === "subscribe" && search.get("hub.verify_token") === expected) {
    return new Response(search.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

/** Directs e comentários em tempo real. Público no middleware; só aceita corpo assinado com META_APP_SECRET. */
export async function POST(request: Request) {
  const raw = await request.text();
  if (!validWebhookSignature(raw, request.headers.get("x-hub-signature-256"))) {
    console.error(`[instagram/webhook] assinatura inválida (${raw.length} bytes)`);
    return new Response("Invalid signature", { status: 401 });
  }
  try {
    // Perfil de outro CRM (ZEISS): segue para lá, sem gravar aqui.
    const targets = forwardTargets(raw);
    if (targets.length) after(() => forwardWebhook(raw, request.headers.get("x-hub-signature-256"), targets));
    const account = await getAccount();
    if (!account) return Response.json({ ok: true, ignored: true });
    const events = parseWebhook(JSON.parse(raw), account);
    if (events.length) {
      await applyEvents(events);
      after(() => enrichEvents(events, account).catch((error) => console.error("[instagram/webhook] perfil/post:", error instanceof Error ? error.message : error)));
    }
    return Response.json({ ok: true });
  } catch (error) {
    // Sem 200 a Meta reenvia: nada se perde numa queda do banco.
    console.error("[instagram/webhook]", error);
    void reportError("instagram.webhook", error).catch(() => undefined);
    return new Response("Error", { status: 500 });
  }
}
