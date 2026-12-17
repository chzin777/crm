"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BookOpen, UserRound, X, type LucideIcon } from "lucide-react";
import { navByHref } from "@/components/nav-items";
import { EXTRA_TABS, closeTab, parseTabs, tabForPath } from "@/lib/crm-tabs";

const STORAGE_KEY = "crm_tabs";
const EXTRA_ICONS: Record<string, LucideIcon> = { "/manual": BookOpen, "/perfil": UserRound };

function readTabs(): string[] {
  try {
    return parseTabs(sessionStorage.getItem(STORAGE_KEY));
  } catch {
    return parseTabs(null);
  }
}

/** Abas das telas abertas. A aba marcada é sempre a da rota atual; fechar a atual troca de tela sem recarregar o site. */
export function TabSystem() {
  const pathname = usePathname();
  const router = useRouter();
  const active = tabForPath(pathname);
  // null até ler o navegador (o servidor não conhece as abas): enquanto isso aparece só a tela atual.
  const [saved, setOpen] = useState<string[] | null>(null);
  const open = saved ?? (active ? [active] : []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a tela aberta entra nas abas guardadas
    setOpen((current) => {
      const tabs = current ?? readTabs();
      return !active || tabs.includes(active) ? tabs : [...tabs, active];
    });
  }, [active]);

  useEffect(() => {
    if (!saved) return;
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ open: saved }));
    } catch { /* navegador sem armazenamento: as abas valem só nesta visita */ }
  }, [saved]);

  // Com muitas abas, a da tela atual nunca fica escondida fora da faixa.
  const activeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, saved]);

  const close = (href: string) => {
    const result = closeTab(open, active, href);
    setOpen(result.open);
    if (result.next) router.push(result.next);
  };

  return (
    <div className="flex h-full min-w-0 flex-1 items-end gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {open.map((href) => {
        const item = navByHref(href);
        const label = item?.title ?? EXTRA_TABS[href];
        const Icon = item?.icon ?? EXTRA_ICONS[href];
        if (!label || !Icon) return null;
        const isActive = href === active;
        return (
          <div
            key={href}
            ref={isActive ? activeRef : undefined}
            className={`group relative mb-[-1px] flex h-11 w-44 min-w-44 max-w-44 shrink-0 items-center justify-between gap-2 overflow-hidden rounded-t-[10px] border px-3 text-[13px] font-medium whitespace-nowrap transition-[background-color,color,opacity] ${
              isActive
                ? "z-10 border-[#dfe3ea] border-b-white bg-white text-[#142344] dark:border-slate-700 dark:border-b-[#051647] dark:bg-[#051647] dark:text-white"
                : "border-transparent bg-[#e7eaf0] text-[#56627a] hover:bg-[#eceef3] hover:text-[#34415e] dark:bg-slate-800/50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            }`}
          >
            {isActive && <span className="absolute inset-x-0 top-0 h-[3px] bg-[#C4D600]" aria-hidden />}
            <Link href={href} aria-current={isActive ? "page" : undefined} className="flex h-full min-w-0 flex-1 items-center gap-2 cursor-pointer hover:cursor-pointer">
              <Icon className={`h-[17px] w-[17px] shrink-0 ${isActive ? "text-[#002187] dark:text-[#C4D600]" : "text-[#6b768c] dark:text-slate-500"}`} />
              <span className="truncate" title={label}>{label}</span>
            </Link>
            {/* Única aba e ainda aberta: não há para onde ir ao fechar. */}
            {!(isActive && open.length === 1) && (
              <button
                type="button"
                onClick={() => close(href)}
                aria-label={`Fechar ${label}`}
                title={`Fechar ${label}`}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[#6b768c] hover:cursor-pointer hover:bg-[#dce1e9] hover:text-[#34415e] dark:hover:bg-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
