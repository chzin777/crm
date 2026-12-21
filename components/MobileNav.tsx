"use client";

import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Menu, X } from "lucide-react";
import { Sidebar } from "@/components/Sidebar";
import { PresenceSelector } from "@/components/PresenceSelector";
import { BOTTOM_SHORTCUTS, navByHref, pageTitle } from "@/components/nav-items";
import { authClient } from "@/lib/auth-client";
import { usePermissions } from "@/hooks/usePermissions";
import { canAccessModule, moduleForPath } from "@/lib/permissions";
import { attentionLabel, useChatAttention } from "@/lib/chat/use-attention";

const DESKTOP_QUERY = "(min-width: 1024px)";
const subscribeDesktop = (notify: () => void) => {
  const media = window.matchMedia(DESKTOP_QUERY);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
};

/** true a partir de 1024 px (sidebar fixa). No servidor vale desktop; o CSS (lg:hidden) já esconde o que não serve. */
export function useIsDesktop() {
  return useSyncExternalStore(subscribeDesktop, () => window.matchMedia(DESKTOP_QUERY).matches, () => true);
}

const noop = () => () => {};

/** Teclado virtual aberto (campo de texto focado): a barra inferior some para não cobrir o campo. */
function useTyping() {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const isField = (target: EventTarget | null) => target instanceof HTMLElement && (target.matches("input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]), textarea, select") || target.isContentEditable);
    const onIn = (event: FocusEvent) => setTyping(isField(event.target));
    const onOut = () => setTyping(false);
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, []);
  return typing;
}

/** Cabeçalho fixo do celular/tablet: menu (gaveta), título da página, status de atendimento e perfil. */
export function MobileHeader({ onMenu }: { onMenu: () => void }) {
  const pathname = usePathname();
  const desktop = useIsDesktop();
  const { data: session } = authClient.useSession();
  const name = session?.user?.name ?? "Usuário";
  const initials = name.split(" ").map((part) => part[0]).slice(0, 2).join("").toUpperCase();
  return (
    <header className="flex h-14 shrink-0 items-center gap-1 border-b border-[#e2e6ee] bg-white/95 px-1.5 pt-[env(safe-area-inset-top)] backdrop-blur lg:hidden dark:border-slate-800 dark:bg-[#051647]/95">
      <button type="button" onClick={onMenu} aria-label="Abrir menu" className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-xl text-[#051647] hover:bg-slate-100 dark:text-white dark:hover:bg-white/10">
        <Menu className="h-6 w-6" />
      </button>
      <img src="/logos/logo-no-text.png" alt="" aria-hidden="true" className="h-8 w-8 shrink-0 rounded-full object-contain" />
      <h1 className="min-w-0 flex-1 truncate px-1 text-[15px] font-semibold text-[#051647] dark:text-white">{pageTitle(pathname)}</h1>
      <div className="shrink-0">{!desktop && <PresenceSelector header />}</div>
      <Link href="/perfil" aria-label={`Meu perfil: ${name}`} className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-xl">
        <span className="grid h-8 w-8 place-items-center rounded-full bg-[#061748] text-[11px] font-bold text-white dark:bg-[#C4D600] dark:text-[#051647]">{initials}</span>
      </Link>
    </header>
  );
}

/** Gaveta lateral com o menu completo (mesmos itens e permissões da sidebar). Fecha no link, fora, no X ou no ESC. */
export function MobileDrawer({ open, onClose, onSearch }: { open: boolean; onClose: () => void; onSearch?: () => void }) {
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  const pathname = usePathname();
  const lastPath = useRef(pathname);
  // Trocou de página (link do menu, da barra inferior ou voltar do navegador): fecha.
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    onClose();
  }, [pathname, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!mounted || !open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[90] lg:hidden">
      <button type="button" aria-label="Fechar menu" onClick={onClose} className="absolute inset-0 h-full w-full cursor-pointer bg-[#051647]/55 backdrop-blur-sm" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Menu principal"
        // Toque em qualquer link do menu (inclusive o da página atual) fecha a gaveta.
        onClickCapture={(event) => { if ((event.target as HTMLElement).closest("a")) onClose(); }}
        className="absolute inset-y-0 left-0 flex w-[min(86vw,320px)] animate-[drawer-in_200ms_ease-out] flex-col bg-[#051647] pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] shadow-2xl"
      >
        <button type="button" onClick={onClose} aria-label="Fechar menu" className="absolute right-2 top-2 z-10 grid h-11 w-11 cursor-pointer place-items-center rounded-xl text-white/80 hover:bg-white/10 hover:text-white">
          <X className="h-5 w-5" />
        </button>
        <Sidebar mobile onSearch={onSearch} />
      </div>
    </div>,
    document.body,
  );
}

function BottomBarInner({ onMenu }: { onMenu: () => void }) {
  const pathname = usePathname();
  const openConversation = !!useSearchParams().get("c");
  const inConversation = openConversation && (pathname === "/chat" || pathname === "/instagram");
  const typing = useTyping();
  const { modules } = usePermissions();
  const canAccess = (href: string) => canAccessModule(moduleForPath(href), modules);
  const attention = useChatAttention(canAccess("/chat"));
  const shortcuts = BOTTOM_SHORTCUTS.filter(canAccess).slice(0, 3).map((href) => navByHref(href)!).filter(Boolean);
  if (inConversation || typing) return null;
  return (
    <nav aria-label="Atalhos" className="shrink-0 border-t border-[#e2e6ee] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden dark:border-slate-800 dark:bg-[#051647]/95">
      <ul className="grid grid-cols-4">
        {shortcuts.map((item) => {
          const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(`${item.href}/`));
          const Icon = item.icon;
          return (
            <li key={item.href}>
              <Link href={item.href} aria-current={active ? "page" : undefined} className={`relative flex min-h-14 cursor-pointer flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium ${active ? "text-[#002187] dark:text-[#C4D600]" : "text-slate-500 dark:text-slate-400"}`}>
                <span className="relative">
                  <Icon className="h-5 w-5" />
                  {item.href === "/chat" && (attention?.count ?? 0) > 0 && (
                    <span className="absolute -right-2.5 -top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#F7915E] px-1 text-[9px] font-bold leading-none text-white">{attentionLabel(attention!.count)}</span>
                  )}
                </span>
                <span className="max-w-full truncate">{item.short ?? item.title}</span>
                {active && <span aria-hidden="true" className="absolute inset-x-5 top-0 h-0.5 rounded-full bg-[#C4D600]" />}
              </Link>
            </li>
          );
        })}
        {Array.from({ length: 3 - shortcuts.length }, (_, index) => <li key={`empty-${index}`} />)}
        <li>
          <button type="button" onClick={onMenu} className="flex min-h-14 w-full cursor-pointer flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <Menu className="h-5 w-5" />
            Menu
          </button>
        </li>
      </ul>
    </nav>
  );
}

/** Barra inferior de acesso rápido (celular/tablet): some com o teclado aberto e dentro de uma conversa do /chat. */
export function MobileBottomBar({ onMenu }: { onMenu: () => void }) {
  const desktop = useIsDesktop();
  if (desktop) return null;
  return <Suspense fallback={null}><BottomBarInner onMenu={onMenu} /></Suspense>;
}
