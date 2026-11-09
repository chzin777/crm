"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { IconeAlerta, IconeCheck } from "@/components/kit/icones";

type ToastKind = "success" | "error";

interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  description?: string;
  dark: boolean;
}

interface ToastApi {
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);
let nextToastId = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const push = useCallback((kind: ToastKind, title: string, description?: string) => {
    const dark = document.documentElement.classList.contains("dark");
    setToasts((current) => [...current, { id: ++nextToastId, kind, title, description, dark }]);
  }, []);

  const api = useMemo<ToastApi>(() => ({
    success: (title, description) => push("success", title, description),
    error: (title, description) => push("error", title, description),
  }), [push]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {toasts.length > 0 && createPortal(
        <div className="pointer-events-none fixed bottom-6 right-4 z-[999999999] flex w-[356px] max-w-[calc(100vw-32px)] flex-col items-end sm:right-8">
          {toasts.map((toast) => (
            <KitToast key={toast.id} toast={toast} onClose={() => setToasts((current) => current.filter((item) => item.id !== toast.id))} />
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

const TOAST_MS = 4000;

/** Aviso do kit Avodah: cartão elevado, ícone num quadrado "ghost" da cor do evento. */
function KitToast({ toast, onClose }: { toast: ToastItem; onClose: () => void }) {
  const [paused, setPaused] = useState(false);
  // O provedor recria onClose a cada aviso novo; o tempo de cada aviso não pode reiniciar por isso.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => close.current(), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [paused]);

  const error = toast.kind === "error";
  const Icon = error ? IconeAlerta : IconeCheck;
  return (
    <div
      role={error ? "alert" : "status"}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="kit-toast-in pointer-events-auto mt-2 flex w-full items-start gap-3 rounded-xl border border-av-line bg-av-elevated px-3.5 py-3 shadow-[var(--av-pop)]"
    >
      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${error ? "bg-av-critical-ghost text-av-critical" : "bg-av-positive-ghost text-av-positive"}`}>
        <Icon size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <b className="block text-[13px] font-semibold text-av-ink">{toast.title}</b>
        {toast.description && <span className="block text-[12.5px] text-av-muted">{toast.description}</span>}
      </div>
      <button type="button" onClick={onClose} aria-label="Fechar aviso" className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-md text-av-faint transition-colors hover:bg-av-sunken hover:text-av-ink">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast deve ser usado dentro de ToastProvider.");
  return context;
}
