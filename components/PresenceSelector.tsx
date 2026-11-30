"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Check } from "lucide-react";
import { useToast } from "@/components/ToastProvider";
import { heartbeatIntervalMs, PRESENCE_DOT, PRESENCE_HINTS, PRESENCE_LABELS, PRESENCE_STATUSES, type PresenceStatus } from "@/lib/chat/presence-status";

const HEARTBEAT_URL = "/api/users/presence/heartbeat";
/** Aba aberta sem interação: mantém a conexão (sem isso, quem só lê a tela aparece Offline para a equipe). */
const SEEN_INTERVAL_MS = 30_000;
type HeartbeatResult = { data?: { status: PresenceStatus; awayAuto?: boolean } } | null;

/** Bolinha de presença (Online verde, Ausente laranja, Offline cinza). */
export function PresenceDot({ status, className = "" }: { status: PresenceStatus; className?: string }) {
  return <span title={PRESENCE_LABELS[status]} aria-label={PRESENCE_LABELS[status]} className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${PRESENCE_DOT[status]} ${className}`} />;
}

/**
 * Status do operador na barra lateral: mostra/troca Online, Ausente e Offline e envia a atividade real
 * (sem atividade além do limite de /configuracoes, o servidor coloca em Ausente; a próxima interação volta).
 */
/** `header`: versão do cabeçalho do celular (alvo de toque de 44 px, menu abre para baixo). */
export function PresenceSelector({ collapsed = false, header = false }: { collapsed?: boolean; header?: boolean }) {
  const toast = useToast();
  const [status, setStatus] = useState<PresenceStatus | null>(null);
  const [awayAuto, setAwayAuto] = useState(false);
  const [open, setOpen] = useState(false);
  const lastSent = useRef(0);
  const intervalMs = useRef(heartbeatIntervalMs(0));
  const boxRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  const apply = useCallback((result: HeartbeatResult) => {
    if (!result?.data) return;
    setStatus(result.data.status);
    setAwayAuto(result.data.awayAuto === true);
  }, []);

  /** Atividade real (clique, digitação, troca de página): no máximo 1 envio a cada 20 s (menos com limite curto). */
  const sendActivity = useCallback(() => {
    const now = Date.now();
    if (now - lastSent.current < intervalMs.current) return;
    lastSent.current = now;
    void fetch(HEARTBEAT_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "activity" }) })
      .then((response) => (response.ok ? response.json() : null))
      .then(apply)
      .catch(() => undefined);
  }, [apply]);

  useEffect(() => {
    let active = true;
    fetch("/api/me/presence", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((result: { data?: { status: PresenceStatus; awayAuto: boolean; inactivitySeconds?: number } } | null) => {
        if (!active || !result?.data) return;
        setStatus(result.data.status);
        setAwayAuto(result.data.awayAuto);
        if (typeof result.data.inactivitySeconds === "number") intervalMs.current = heartbeatIntervalMs(result.data.inactivitySeconds);
      })
      .catch(() => undefined);
    const onInteraction = () => sendActivity();
    // Voltar para a aba é atividade; a aba escondida não manda nada (o servidor decide pelo último sinal).
    const onVisible = () => { if (document.visibilityState === "visible") sendActivity(); };
    window.addEventListener("pointerdown", onInteraction, { passive: true });
    window.addEventListener("keydown", onInteraction);
    document.addEventListener("visibilitychange", onVisible);
    const seen = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void fetch(HEARTBEAT_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "seen" }) })
        .then((response) => (response.ok ? response.json() : null))
        .then((result: HeartbeatResult) => { if (active) apply(result); })
        .catch(() => undefined);
    }, SEEN_INTERVAL_MS);
    return () => {
      active = false;
      window.removeEventListener("pointerdown", onInteraction);
      window.removeEventListener("keydown", onInteraction);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(seen);
    };
  }, [sendActivity, apply]);

  // Navegar entre páginas conta como atividade.
  useEffect(() => {
    if (pathname) sendActivity();
  }, [pathname, sendActivity]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!boxRef.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const choose = async (next: PresenceStatus) => {
    setOpen(false);
    const previous = status;
    setStatus(next);
    setAwayAuto(false);
    try {
      const response = await fetch("/api/me/presence", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: next }) });
      if (!response.ok) throw new Error();
      toast.success(`Status: ${PRESENCE_LABELS[next]}`, PRESENCE_HINTS[next]);
    } catch {
      setStatus(previous);
      toast.error("Não foi possível alterar o status.");
    }
  };

  if (!status) return null;

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        title={collapsed ? `${PRESENCE_LABELS[status]}${awayAuto ? " (inatividade)" : ""}` : undefined}
        onClick={() => setOpen((value) => !value)}
        className={`flex w-full items-center rounded-lg px-2 py-1.5 text-[12px] font-semibold text-[#47536a] transition hover:cursor-pointer hover:bg-[#f7f8fa] dark:text-slate-300 dark:hover:bg-white/5 ${header ? "min-h-11" : ""} ${collapsed ? "justify-center" : "gap-2 text-left"}`}
      >
        <PresenceDot status={status} />
        {!collapsed && <span className="min-w-0 flex-1 truncate">{PRESENCE_LABELS[status]}{awayAuto ? " · inatividade" : ""}</span>}
      </button>
      {!collapsed && !header && status !== "ONLINE" && !awayAuto && (
        // Escolha manual: navegar não muda o status; o aviso lembra e volta a Online em 1 clique.
        <button type="button" onClick={() => void choose("ONLINE")} className="mt-0.5 w-full cursor-pointer break-words rounded-lg px-2 py-1 text-left text-[11px] leading-snug text-[#929bad] transition hover:bg-[#f7f8fa] hover:text-[#002187] dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-[#C4D600]">
          Você está definido manualmente como {status === "OFFLINE" ? "Offline" : "Ausente"} — clique para ficar Online
        </button>
      )}
      {open && (
        <div role="menu" aria-label="Status de atendimento" className={`absolute z-40 mb-2 min-w-[240px] rounded-xl border border-[#e5e8ee] bg-white p-1.5 shadow-[0_8px_24px_rgba(20,35,68,0.14)] dark:border-slate-700 dark:bg-[#07194f] ${header ? "right-0 top-full mt-2 w-[min(280px,calc(100vw-1.5rem))]" : collapsed ? "bottom-0 left-full ml-2" : "bottom-full left-0 right-0"}`}>
          {PRESENCE_STATUSES.map((option) => (
            <button key={option} type="button" role="menuitemradio" aria-checked={status === option} onClick={() => void choose(option)} className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:cursor-pointer hover:bg-[#f5f7fb] dark:hover:bg-white/10">
              <PresenceDot status={option} className="mt-1" />
              <span className="min-w-0 flex-1 break-words">
                <span className="block text-[12px] font-semibold text-[#34415e] dark:text-white">{PRESENCE_LABELS[option]}</span>
                <span className="block text-[11px] text-[#929bad] dark:text-slate-400">{PRESENCE_HINTS[option]}</span>
              </span>
              {status === option && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#002187] dark:text-[#C4D600]" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
