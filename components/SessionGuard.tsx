"use client";
import { useEffect } from "react";

// Páginas abertas sem login (indicação, rastreio, links públicos): nunca expulsar.
const PUBLIC_PREFIXES = ["/r/", "/i/", "/w/"];
const CHECK_INTERVAL_MS = 60_000;

/**
 * Sessão expirada = volta para o login na hora. Confere a sessão a cada minuto, ao voltar para a aba
 * e sempre que uma chamada /api/ responder 401 (ex.: envio de mensagem no /chat).
 */
export function SessionGuard() {
  useEffect(() => {
    if (PUBLIC_PREFIXES.some((prefix) => window.location.pathname.startsWith(prefix))) return;

    const originalFetch = window.fetch;
    let checking = false;
    let redirecting = false;

    const kickToLogin = () => {
      if (redirecting) return;
      redirecting = true;
      const callbackUrl = window.location.pathname + window.location.search;
      window.location.replace(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
    };

    const checkSession = async () => {
      if (checking || redirecting) return;
      checking = true;
      try {
        const response = await originalFetch("/api/auth/get-session", { cache: "no-store", credentials: "same-origin" });
        if (response.status === 401) return kickToLogin();
        if (!response.ok) return; // servidor fora / deploy: não expulsa por erro temporário
        const data = await response.json().catch(() => undefined);
        if (data === null || (data && typeof data === "object" && !("session" in data))) kickToLogin();
      } catch {
        // sem rede: tenta de novo no próximo ciclo
      } finally {
        checking = false;
      }
    };

    window.fetch = async (input, init) => {
      const response = await originalFetch(input, init);
      if (response.status === 401) {
        const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const url = new URL(rawUrl, window.location.origin);
        if (url.origin === window.location.origin && url.pathname.startsWith("/api/") && !url.pathname.startsWith("/api/auth")) {
          void checkSession();
        }
      }
      return response;
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") void checkSession();
    };
    const interval = window.setInterval(() => void checkSession(), CHECK_INTERVAL_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    void checkSession();

    return () => {
      window.fetch = originalFetch;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  return null;
}
