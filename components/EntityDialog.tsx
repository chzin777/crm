"use client";

import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

const subscribeToMount = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

interface EntityDialogProps {
  titleId: string;
  title: string;
  description: string;
  onClose: () => void;
  children: React.ReactNode;
  /** "sheet": gaveta que sobe de baixo no celular e vira diálogo centralizado no desktop. */
  /** "center": centralizado, até 768 px, altura do conteúdo (máx. 90dvh) com rolagem interna. */
  size?: "sm" | "md" | "lg" | "wizard" | "campaign-wizard" | "tabs" | "panel" | "xl" | "2xl" | "sheet" | "drawer" | "center";
  fixedHeight?: boolean;
  /** Cabeçalho próprio no lugar de título + descrição (o título continua para leitores de tela). */
  header?: React.ReactNode;
  /** Fundo só escurecido, sem desfoque: sobre tela com animação contínua o desfoque é refeito a cada quadro e trava. */
  plainOverlay?: boolean;
}

export function EntityDialog({ titleId, title, description, onClose, children, size = "md", fixedHeight = false, header, plainOverlay = false }: EntityDialogProps) {
  const mounted = useSyncExternalStore(subscribeToMount, clientSnapshot, serverSnapshot);

  const dialog = (
    <div
      className={`fixed inset-0 z-[100] flex ${plainOverlay ? "bg-[#051647]/70" : "bg-[#051647]/55 backdrop-blur-sm"} ${size === "drawer" ? "justify-end p-0" : size === "sheet" ? "justify-center items-end p-0 sm:items-center sm:p-4" : "justify-center items-center p-2 sm:p-4"}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`flex max-h-[94dvh] w-full min-w-0 flex-col sm:max-h-[90dvh] overflow-hidden border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-[#07194f] 2xl:p-6 ${size === "drawer" ? "h-full max-h-full max-w-[min(1100px,100vw)] rounded-none sm:rounded-l-2xl sm:rounded-r-none" : size === "sheet" ? "max-w-lg animate-[sheet-up_220ms_ease-out] rounded-t-3xl pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-2xl" : "rounded-2xl"} ${size === "drawer" || size === "sheet" ? "" : size === "sm" ? `${fixedHeight ? "h-[min(640px,90vh)]" : ""} max-w-md` : size === "wizard" ? "h-[560px] max-w-4xl" : size === "campaign-wizard" ? "h-[min(900px,92dvh)] max-h-[92dvh] w-[96vw] max-w-4xl" : size === "tabs" ? "h-[740px] max-w-2xl" : size === "panel" ? "h-[85vh] max-h-[85vh] max-w-3xl" : size === "xl" ? "h-[85vh] max-h-[85vh] w-[94vw] max-w-6xl" : size === "2xl" ? "h-[88vh] max-h-[88vh] w-[95vw] max-w-[1400px]" : size === "center" ? `${fixedHeight ? "h-[min(720px,90dvh)] " : ""}max-w-3xl` : `h-[min(640px,90vh)] ${size === "lg" ? "max-w-5xl" : "max-w-xl"}`}`}
      >
        <header className="mb-4 shrink-0 2xl:mb-5">
          <div className="flex items-start justify-between gap-4">
            {header ? (
              <div className="min-w-0 flex-1">
                <h2 id={titleId} className="sr-only">{title}</h2>
                {header}
              </div>
            ) : (
              <div className="min-w-0">
                <h2 id={titleId} className="text-base font-bold text-slate-900 dark:text-white">{title}</h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{description}</p>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              title="Fechar"
              className="grid h-10 w-10 shrink-0 place-items-center sm:h-8 sm:w-8 rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer hover:cursor-pointer"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                <path d="m18 6-12 12M6 6l12 12" />
              </svg>
            </button>
          </div>
        </header>
        <div className={`flex min-h-0 flex-1 flex-col overscroll-contain ${size === "panel" ? "overflow-hidden" : "overflow-y-auto"}`}>
          {children}
        </div>
      </section>
    </div>
  );

  if (!mounted) return null;
  return createPortal(dialog, document.body);
}
