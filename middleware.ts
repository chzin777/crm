import { getSessionCookie } from "better-auth/cookies";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const PUBLIC_PATHS = ["/login", "/api/health", "/recuperar-senha", "/redefinir-senha", "/api/auth", "/api/whatsapp/webhook", "/api/instagram/webhook", "/api/instagram/media/", "/api/chat/clock", "/api/automations/webhook/", "/api/webhooks/automacoes/","/api/contacts/sync", "/api/stores/sync", "/api/vendas/metas/sync", "/exclusao-de-dados", "/politica-de-privacidade", "/termos-de-servico", "/r/", "/i/", "/_next", "/favicon.ico", "/icon.png", "/logos", "/images/brasil-point-transparent.png", "/w/", "/e/", "/api/email/unsubscribe", "/api/webhooks/resend"];

/** Host do subdomínio da Indicação Premiada (REFERRAL_BASE_URL, ex.: https://indique.oticasbrasil.com.br), se for um host próprio. */
function referralHost() {
  try {
    const base = process.env.REFERRAL_BASE_URL;
    if (!base) return null;
    const url = new URL(base);
    return url.pathname.replace(/\/+$/, "") === "" ? url.host.toLowerCase() : null;
  } catch {
    return null;
  }
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Subdomínio dedicado da indicação: /<código> vira /i/<código>; nada além do link fica exposto nesse host.
  const indiqueHost = referralHost();
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "").toLowerCase();
  if (indiqueHost && host === indiqueHost && !pathname.startsWith("/_next")) {
    const code = pathname.replace(/^\/+(i\/)?/, "").split("/")[0] ?? "";
    if (/^[A-Za-z0-9]{6,12}$/.test(code)) return NextResponse.rewrite(new URL(`/i/${code}`, request.url));
    return new NextResponse("Link não encontrado.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }

  // Allow public paths without auth check
  if (PUBLIC_PATHS.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  // Chamada servidor a servidor do e-commerce: a própria rota valida INTEGRATION_SHARED_SECRET.
  if (request.method === "POST" && (pathname === "/api/integrations/ecommerce/events" || pathname === "/api/integrations/ecommerce/admin-auth" || pathname === "/api/integrations/ecommerce/customer-profile" || pathname === "/api/integrations/ecommerce/market-price" || pathname === "/api/integrations/ecommerce/sales-ranking")) {
    return NextResponse.next();
  }

  // Better Auth usa o prefixo __Secure- quando BETTER_AUTH_URL é https; getSessionCookie cobre os dois nomes.
  if (!getSessionCookie(request)) {
    // Chamada de API sem sessão: responde 401 com mensagem clara (o redirect virava "erro ao enviar" genérico).
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Sua sessão expirou. Atualize a página e entre novamente." }, { status: 401 });
    }
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Log de atividades (/logs): marca a requisição que altera dados; a checagem de sessão no servidor grava quem fez.
  // Os cabeçalhos vindos do navegador são sempre descartados (não dá para forjar).
  const forwarded = new Headers(request.headers);
  forwarded.delete("x-audit-id");
  forwarded.delete("x-audit-method");
  forwarded.delete("x-audit-path");
  if (pathname.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    forwarded.set("x-audit-id", crypto.randomUUID());
    forwarded.set("x-audit-method", request.method);
    forwarded.set("x-audit-path", pathname);
  }
  return NextResponse.next({ request: { headers: forwarded } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png).*)"],
};
