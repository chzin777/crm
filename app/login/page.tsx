"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { Vitrine } from "@/components/entrada/Vitrine";

/* Tela de entrada no mesmo desenho do SAC Avodah: meia-lua com o formulário sobre o fundo animado. */

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    try {
      const stored = localStorage.getItem("crm_remembered_email");
      if (stored) {
        setEmail(stored);
        setRememberMe(true);
      }
    } catch { /* armazenamento indisponível */ }
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSubmitting(true);
    setErrorMessage("");

    try {
      try {
        if (rememberMe) localStorage.setItem("crm_remembered_email", email.trim());
        else localStorage.removeItem("crm_remembered_email");
      } catch { /* armazenamento indisponível */ }

      // Login central: o servidor confere no SAC Avodah e abre a sessão do CRM.
      const response = await fetch("/api/auth-sac/entrar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
        credentials: "same-origin",
      });
      const result = (await response.json().catch(() => null)) as { token?: string; erro?: string } | null;
      if (!response.ok) {
        setErrorMessage(result?.erro ?? "E-mail ou senha inválidos. Confira seus dados e tente novamente.");
        return;
      }

      // Atrás de proxy/túnel o Better Auth pode não gravar o cookie de sessão sozinho.
      if (result?.token) {
        const secure = window.location.protocol === "https:" ? "; Secure" : "";
        document.cookie = `better-auth.session_token=${result.token}; path=/; max-age=86400; SameSite=Lax${secure}`;
      }

      const callbackUrl = searchParams.get("callbackUrl");
      const destination =
        callbackUrl?.startsWith("/") && !callbackUrl.startsWith("//")
          ? callbackUrl
          : "/painel";
      router.prefetch(destination);
      window.location.href = destination;
    } catch {
      setErrorMessage("Não foi possível entrar agora. Verifique sua conexão e tente novamente.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const fieldClass =
    "h-11 rounded-xl border border-av-line bg-av-sunken px-3.5 text-[14.5px] text-av-ink outline-none transition-colors placeholder:text-av-faint focus:border-av-acento focus:bg-av-surface";

  return (
    <main className="relative min-h-dvh overflow-hidden">
      {/* A cena ocupa a tela inteira: nada de coluna sólida cortando o fundo */}
      <Vitrine />

      <section className="relative z-10 flex min-h-dvh items-center justify-center px-5 py-12 lg:block lg:px-0 lg:py-0">
        <div className="meia-lua">
          <div className="flex w-full max-w-[310px] flex-col gap-6">
            <span className="flex flex-col">
              <span
                role="img"
                aria-label="Avodah Optical"
                className="block h-[54px] w-[168px] bg-[url(/brand/avodah-logo-escura.png)] bg-contain bg-left bg-no-repeat opacity-[0.88] dark:bg-[url(/brand/avodah-logo.png)] dark:opacity-100"
              />
              <span className="mt-2 text-[10.5px] font-medium uppercase tracking-[0.26em] text-av-acento">CRM Avodah</span>
            </span>

            <div>
              <h1 className="text-[21px] font-semibold tracking-tight text-av-ink">Entrar no CRM</h1>
              <p className="mb-5 mt-1.5 text-[13px] leading-relaxed text-av-muted">Use o mesmo e-mail e senha do SAC.</p>

              <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                <label className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-medium text-av-ink-soft">E-mail</span>
                  <input
                    type="email"
                    name="email"
                    autoComplete="username"
                    autoFocus
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@avodahoptical.com.br"
                    className={fieldClass}
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-medium text-av-ink-soft">Senha</span>
                  <input
                    type="password"
                    name="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={fieldClass}
                  />
                </label>

                {/* "Lembrar de mim": caixa de verdade escondida atrás do desenho, o teclado continua chegando nela. */}
                <label className="group flex cursor-pointer select-none items-center gap-2.5 text-[13.5px] text-av-ink-soft">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="peer sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className="grid size-[18px] shrink-0 place-items-center rounded-[6px] border border-av-line-strong bg-av-sunken transition-colors peer-checked:border-av-acento peer-checked:bg-av-acento peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-av-acento peer-checked:[&>svg]:opacity-100"
                  >
                    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" className="opacity-0 transition-opacity">
                      <path d="M2.5 6.4 4.8 8.7 9.5 3.7" stroke="var(--av-on-acento)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                  Lembrar de mim
                </label>

                {errorMessage && (
                  <p role="alert" className="rounded-xl border border-av-critical/25 bg-av-critical-ghost px-3.5 py-2.5 text-[13.5px] leading-relaxed text-av-critical">
                    {errorMessage}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-av-acento px-4 text-[14px] font-medium text-av-on-acento shadow-[0_6px_18px_-8px_var(--av-acento)] transition-[transform,box-shadow] hover:shadow-[0_8px_22px_-6px_var(--av-acento)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {isSubmitting && <span aria-hidden="true" className="av-spin sm" />}
                  {isSubmitting ? "Entrando…" : "Entrar"}
                </button>
              </form>

              {/* A senha é a do SAC: é lá que ela se recupera. */}
              <a href="https://sac.avodahoptical.com.br/recuperar" target="_blank" rel="noopener noreferrer" className="mt-4 inline-block text-[13px] text-av-muted underline-offset-4 hover:text-av-acento hover:underline">
                Esqueci minha senha
              </a>
            </div>

            <p className="text-center text-[12.5px] text-av-faint">Grupo Avodah — uso interno</p>
          </div>
        </div>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<LoadingSpinner label="Carregando..." fullScreen />}>
      <LoginContent />
    </Suspense>
  );
}
