"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, LockKeyhole, Mail, MessageCircle, Sparkles, Timer, Users } from "lucide-react";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { ThemeSwitch } from "@/components/ThemeSwitch";
import { useCrmTheme } from "@/hooks/useCrmTheme";
import { authClient } from "@/lib/auth-client";

/* Prévia ilustrativa do painel, no lado direito: mostra o produto em vez de uma vitrine. */
const PREVIEW_KPIS = [
  { label: "Atendimentos", value: "1.284", delta: "▲ 12,4%", tone: "var(--av-acento)", icon: MessageCircle },
  { label: "Clientes ativos", value: "8.912", delta: "▲ 3,1%", tone: "var(--av-info)", icon: Users },
  { label: "Tempo médio", value: "04:32", delta: "▼ 38s", tone: "var(--av-ai)", icon: Timer },
] as const;

const PREVIEW_QUEUE = [
  { initials: "JR", name: "João Ribeiro", topic: "Pedido atrasado", time: "12:04", tone: "var(--av-critical)" },
  { initials: "AL", name: "Ana Lima", topic: "Segunda via de boleto", time: "06:51", tone: "var(--av-caution)" },
  { initials: "CP", name: "Carlos Pereira", topic: "Troca de armação", time: "02:10", tone: "var(--av-acento)" },
] as const;

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isDark, toggleTheme } = useCrmTheme();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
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

      const result = await authClient.signIn.email({ email: email.trim(), password });
      if (result.error) {
        setErrorMessage("E-mail ou senha inválidos. Confira seus dados e tente novamente.");
        return;
      }

      // Atrás de proxy/túnel o Better Auth pode não gravar o cookie de sessão sozinho.
      if (result.data?.token) {
        const secure = window.location.protocol === "https:" ? "; Secure" : "";
        document.cookie = `better-auth.session_token=${result.data.token}; path=/; max-age=86400; SameSite=Lax${secure}`;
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
    "h-11 w-full rounded-[10px] border border-av-line-strong bg-av-sunken pl-10 pr-4 text-sm text-av-ink outline-none transition-[border-color,box-shadow] placeholder:text-av-faint focus:border-av-acento focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--av-acento)_22%,transparent)]";

  return (
    <main className="relative grid min-h-dvh overflow-y-auto lg:grid-cols-[minmax(420px,520px)_1fr]">
      {/* Formulário */}
      <section className="relative z-10 flex min-h-dvh flex-col px-6 py-7 sm:px-12">
        <header className="flex items-center justify-between gap-4">
          <span className="block h-10 w-[130px] bg-[url(/brand/avodah-logo-escura.png)] bg-contain bg-left bg-no-repeat dark:bg-[url(/brand/avodah-logo.png)]" role="img" aria-label="Avodah Optical" />
          <ThemeSwitch isDark={isDark} onToggle={toggleTheme} />
        </header>

        <div className="mx-auto flex w-full max-w-[360px] flex-1 flex-col justify-center gap-7 py-10">
          <div>
            <span className="av-eyebrow">Avodah CRM · Relacionamento</span>
            <h1 className="mt-3 text-[34px] font-semibold leading-[1.05] text-av-ink">
              Ferramenta de trabalho,<br /><span className="text-av-acento">não vitrine.</span>
            </h1>
            <p className="mt-3 text-[14px] text-av-muted">Entre com seu e-mail corporativo para continuar.</p>
          </div>

          <form className="grid gap-4" onSubmit={handleSubmit}>
            <label className="grid gap-1.5 text-[12.5px] font-medium text-av-muted">
              E-mail
              <span className="relative block">
                <Mail aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-av-faint" />
                <input
                  type="email"
                  name="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="voce@avodahoptical.com.br"
                  className={fieldClass}
                />
              </span>
            </label>

            <label className="grid gap-1.5 text-[12.5px] font-medium text-av-muted">
              Senha
              <span className="relative block">
                <LockKeyhole aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-av-faint" />
                <input
                  type={showPassword ? "text" : "password"}
                  name="password"
                  autoComplete="current-password"
                  required
                  minLength={12}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Sua senha"
                  className={`${fieldClass} pr-12`}
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-av-faint transition-colors hover:bg-av-surface hover:text-av-ink cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </span>
            </label>

            {errorMessage && (
              <p role="alert" className="rounded-[10px] bg-av-critical-ghost px-3 py-2.5 text-[13px] text-av-critical">
                {errorMessage}
              </p>
            )}

            <div className="flex items-center justify-between gap-3">
              <label className="flex select-none items-center gap-2.5 text-[13px] text-av-muted cursor-pointer">
                <button
                  type="button"
                  role="switch"
                  aria-checked={rememberMe}
                  onClick={() => setRememberMe((v) => !v)}
                  className={`relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors cursor-pointer ${rememberMe ? "bg-av-acento" : "bg-av-line-strong"}`}
                >
                  <span className={`absolute top-[3px] h-4 w-4 rounded-full bg-white transition-[left] duration-200 ${rememberMe ? "left-[19px]" : "left-[3px]"}`} />
                </button>
                Lembrar de mim
              </label>
              <a href="/recuperar-senha" className="text-[13px] font-medium text-av-acento hover:underline">
                Esqueci minha senha
              </a>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-1 inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-av-acento px-4 text-[14px] font-medium text-av-on-acento transition-[transform,box-shadow] hover:shadow-[0_6px_18px_-6px_var(--av-acento)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-70 cursor-pointer"
            >
              {isSubmitting && <span aria-hidden="true" className="h-[15px] w-[15px] animate-spin rounded-full border-2 border-current/30 border-t-current" />}
              {isSubmitting ? "Entrando..." : "Entrar"}
            </button>
          </form>
        </div>

        <footer className="mono text-[11px] text-av-faint">Ambiente interno · Acesso restrito</footer>
      </section>

      {/* Prévia do produto */}
      <aside aria-hidden="true" className="relative hidden overflow-hidden border-l border-av-line bg-av-sunken lg:block">
        <div className="absolute inset-0" style={{ backgroundImage: "var(--av-glow)" }} />
        <div className="absolute left-[10%] top-1/2 grid w-[min(720px,80%)] -translate-y-1/2 gap-3.5">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-[22px] font-semibold text-av-ink">Bom dia, equipe</p>
              <p className="text-[13px] text-av-faint">Visão geral do relacionamento com clientes</p>
            </div>
            <span className="mono flex items-center gap-2 rounded-full bg-av-positive-ghost px-2.5 py-1.5 text-[12px] font-medium text-av-positive">
              <i className="av-live-dot" />WhatsApp conectado
            </span>
          </div>
          <div className="grid grid-cols-3 gap-3.5">
            {PREVIEW_KPIS.map((kpi) => (
              <div key={kpi.label} className="av-card relative overflow-hidden px-[18px] py-4">
                <p className="flex items-center gap-2 text-[12.5px] font-medium text-av-muted">
                  <kpi.icon className="h-3.5 w-3.5" style={{ color: kpi.tone }} />{kpi.label}
                </p>
                <p className="num mt-2 text-[28px] font-semibold tracking-tight text-av-ink">{kpi.value}</p>
                <p className="mono text-[12px] font-medium text-av-positive">{kpi.delta}</p>
              </div>
            ))}
          </div>
          <div className="av-card p-[18px]">
            <p className="mb-3.5 flex items-center justify-between text-[14px] font-semibold text-av-ink">
              Fila agora
              <span className="flex items-center gap-1.5 rounded-full bg-av-caution-ghost px-2 py-0.5 text-[11.5px] font-medium text-av-caution">
                <i className="h-1.5 w-1.5 rounded-full bg-current" />3 aguardando
              </span>
            </p>
            <div className="grid gap-2">
              {PREVIEW_QUEUE.map((item) => (
                <div key={item.name} className="flex items-center gap-3 rounded-[10px] border border-av-line bg-av-sunken p-2.5">
                  <span className="grid h-8 w-8 place-items-center rounded-full text-[12px] font-semibold text-white" style={{ background: item.tone }}>{item.initials}</span>
                  <span className="min-w-0">
                    <b className="block text-[13px] font-semibold text-av-ink">{item.name}</b>
                    <span className="block text-[12px] text-av-faint">{item.topic}</span>
                  </span>
                  <span className="mono ml-auto text-[12px] font-medium" style={{ color: item.tone }}>{item.time}</span>
                </div>
              ))}
              <div className="flex items-center gap-3 rounded-[10px] border border-av-line bg-av-sunken p-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-av-ai text-[12px] font-semibold text-white"><Sparkles className="h-4 w-4" /></span>
                <span className="min-w-0">
                  <b className="block text-[13px] font-semibold text-av-ink">Beatriz Rocha</b>
                  <span className="block text-[12px] text-av-faint">Fluxo automático respondendo…</span>
                </span>
                <span className="ml-auto rounded-full bg-av-ai-ghost px-2 py-0.5 text-[11.5px] font-medium text-av-ai">Bot</span>
              </div>
            </div>
          </div>
        </div>
      </aside>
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
