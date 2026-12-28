"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { MenuButton } from "@/components/nav-items";

export type FlyoutAnchor = { id: string; top: number; left: number; focus: boolean };

/** Menu recolhido: painel ao lado do ícone com o nome das telas do grupo (no body, para a rolagem do menu não cortar). */
export function SidebarFlyout({ anchor, label, items, activeHref, badge, onEnter, onLeave, onClose }: {
  anchor: FlyoutAnchor;
  label: string;
  items: MenuButton[];
  activeHref: string | null;
  badge: (item: MenuButton) => React.ReactNode;
  onEnter: () => void;
  onLeave: () => void;
  onClose: (returnFocus: boolean) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);

  // Grupo perto do rodapé: sobe o painel para caber inteiro na tela.
  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    element.style.top = `${Math.max(8, Math.min(anchor.top, window.innerHeight - element.offsetHeight - 8))}px`;
    if (anchor.focus) element.querySelector("a")?.focus();
  }, [anchor]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(true); };
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element;
      if (!panel.current?.contains(target) && !target.closest?.("[data-flyout-trigger]")) onClose(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [onClose]);

  return createPortal(
    // O recuo à esquerda faz parte do painel: o mouse atravessa do ícone até aqui sem fechar.
    <div ref={panel} onMouseEnter={onEnter} onMouseLeave={onLeave} style={{ top: anchor.top, left: anchor.left }} className="fixed z-[60] pl-3">
      <nav aria-label={label} className="soft-pop-in max-h-[calc(100vh-1rem)] w-60 overflow-y-auto rounded-xl bg-[#051647] p-2 shadow-2xl ring-1 ring-white/15 motion-reduce:animate-none">
        <p className="px-3 pb-1.5 pt-1 text-[13px] font-bold text-white">{label}</p>
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeHref !== null && item.hrefs.includes(activeHref);
          return (
            <Link key={item.href} href={item.href} onClick={() => onClose(false)} aria-current={active ? "page" : undefined} className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#C4D600] ${active ? "bg-[#C4D600] text-[#051647]" : "text-white/80 hover:bg-white/10 hover:text-white"}`}>
              <Icon className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{item.label ?? item.title}</span>
              {badge(item)}
            </Link>
          );
        })}
      </nav>
    </div>,
    document.body,
  );
}
