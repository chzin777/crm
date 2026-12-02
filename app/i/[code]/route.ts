import { captureLead, isLive, ReferralError, registerClick, resolvePublicCode, storeWhatsappNumber, whatsappUrl } from "@/lib/referrals/server";
import { CODE_PATTERN, firstName, prefilledMessage } from "@/lib/referrals/shared";

type Context = { params: Promise<{ code: string }> };

/** Robôs de pré-visualização (WhatsApp, Facebook...) abrem o link sem a pessoa clicar: não contam como clique. */
const PREVIEW_BOT = /facebookexternalhit|facebot|whatsapp|telegrambot|slackbot|twitterbot|linkedinbot|discordbot|skypeuripreview|googlebot|bingbot|bot\b|crawler|spider|preview/i;

const escape = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

function page(title: string, body: string, status = 200) {
  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${escape(title)}</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:flex;align-items:center;justify-content:center;background:#051647;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#0f172a;padding:16px}
.card{width:100%;max-width:400px;background:#fff;border-radius:20px;padding:24px;box-shadow:0 20px 50px -20px rgba(0,0,0,.5)}
.tag{display:inline-block;font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#F7915E}h1{margin:6px 0 4px;font-size:22px;color:#051647;line-height:1.25}
p{margin:0 0 16px;font-size:14px;color:#475569;line-height:1.5}label{display:block;font-size:12px;font-weight:600;color:#334155;margin:0 0 4px}
input{width:100%;height:44px;border:1px solid #cbd5e1;border-radius:12px;padding:0 12px;font-size:15px;margin-bottom:12px}input:focus{outline:none;border-color:#002187}
button,a.btn{display:flex;align-items:center;justify-content:center;width:100%;height:46px;border:0;border-radius:12px;background:#C4D600;color:#051647;font-weight:700;font-size:15px;cursor:pointer;text-decoration:none}
.prize{background:#f1f5f9;border-radius:12px;padding:10px 12px;font-size:13px;color:#051647;margin-bottom:16px}small{display:block;margin-top:12px;font-size:11px;color:#94a3b8;text-align:center}
</style></head><body><main class="card">${body}</main></body></html>`;
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

const notFound = () => page("Link não encontrado", `<span class="tag">Óticas Brasil</span><h1>Link não encontrado</h1><p>Confira o link que você recebeu ou fale com quem te indicou.</p>`, 404);

async function load(code: string) {
  if (!CODE_PATTERN.test(code.toUpperCase())) return null;
  return resolvePublicCode(code).catch(() => null);
}

async function destination(found: NonNullable<Awaited<ReturnType<typeof load>>>) {
  const number = await storeWhatsappNumber();
  if (!number) return null;
  return whatsappUrl(number, prefilledMessage(found.campaign.welcomeMessage, found.row.code, firstName(found.referrerName)));
}

/**
 * Link público da indicação (domínio do CRM em /i/<código> ou subdomínio dedicado, reescrito pelo middleware):
 * registra o clique sem travar e abre o WhatsApp da loja com [REF:CÓDIGO]; no modo formulário pede nome e WhatsApp antes.
 */
export async function GET(request: Request, { params }: Context) {
  const { code } = await params;
  const found = await load(code);
  if (!found) return notFound();
  if (!isLive(found.campaign)) {
    return page("Campanha encerrada", `<span class="tag">Indicação Premiada</span><h1>Esta campanha não está mais valendo</h1><p>Mas a Óticas Brasil continua pertinho de você. Fale com a gente pelo WhatsApp ou visite uma loja.</p>`);
  }
  const userAgent = request.headers.get("user-agent") ?? "";
  if (!PREVIEW_BOT.test(userAgent)) {
    const url = new URL(request.url);
    await registerClick(found.row.id, found.campaign.id, {
      source: url.searchParams.get("src") ?? url.searchParams.get("utm_source") ?? "",
      userAgent,
      referer: request.headers.get("referer") ?? "",
      host: request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "",
    }).catch((error: unknown) => console.error(`[indicacoes] clique em ${code} não registrado:`, error));
  }
  if (found.campaign.captureMode === "formulario") {
    const who = escape(firstName(found.referrerName) || "Um amigo");
    return page("Indicação Premiada", `<span class="tag">Indicação Premiada</span><h1>${who} indicou você!</h1>
<p>Deixe seu nome e WhatsApp para garantir o seu presente. Em seguida abrimos a conversa com a nossa equipe.</p>
<form method="post"><label for="n">Seu nome</label><input id="n" name="name" required maxlength="120" autocomplete="name">
<label for="p">Seu WhatsApp (com DDD)</label><input id="p" name="phone" required inputmode="tel" maxlength="20" autocomplete="tel" placeholder="(62) 99999-9999">
<button type="submit">Quero meu presente</button></form><small>Seus dados são usados só para este atendimento.</small>`);
  }
  const target = await destination(found);
  if (!target) return page("Indisponível", `<span class="tag">Óticas Brasil</span><h1>WhatsApp indisponível agora</h1><p>Tente de novo em alguns minutos.</p>`, 503);
  return new Response(null, { status: 302, headers: { Location: target, "Cache-Control": "no-store" } });
}

/** Modo formulário: grava o indicado (CLICADO) e segue para o WhatsApp. */
export async function POST(request: Request, { params }: Context) {
  const { code } = await params;
  const found = await load(code);
  if (!found || !isLive(found.campaign)) return notFound();
  const form = await request.formData().catch(() => null);
  const name = String(form?.get("name") ?? "").trim();
  const phone = String(form?.get("phone") ?? "").trim();
  try {
    if (name.length < 2) throw new ReferralError("Informe seu nome.");
    await captureLead(found.row.id, { name, phone });
  } catch (error) {
    const message = error instanceof ReferralError ? error.message : "Não foi possível registrar agora.";
    return page("Indicação Premiada", `<span class="tag">Indicação Premiada</span><h1>Quase lá</h1><p>${escape(message)}</p><a class="btn" href="">Tentar de novo</a>`, 400);
  }
  const target = await destination(found);
  if (!target) return page("Indisponível", `<span class="tag">Óticas Brasil</span><h1>WhatsApp indisponível agora</h1><p>Tente de novo em alguns minutos.</p>`, 503);
  return new Response(null, { status: 303, headers: { Location: target, "Cache-Control": "no-store" } });
}
