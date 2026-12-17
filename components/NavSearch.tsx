"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { BookOpen, CornerDownLeft, Search, User } from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import { MENU_ITEMS, NAV_GROUPS, searchNav, type NavItem } from "@/components/nav-items";
import { usePermissions } from "@/hooks/usePermissions";
import { canAccessModule, moduleForPath } from "@/lib/permissions";

const EXTRA: NavItem[] = [
  { title: "Manual do sistema", href: "/manual", icon: BookOpen },
  { title: "Meu perfil", href: "/perfil", icon: User },
];

/** Ctrl+K (ou Cmd+K) abre a busca de telas. No /manual o atalho continua sendo da busca do próprio manual. */
export function useNavSearchShortcut(onOpen: () => void) {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname === "/manual") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      event.preventDefault();
      onOpen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pathname, onOpen]);
}

/** Busca rápida de telas: digita, escolhe com as setas e Enter. Só mostra o que a pessoa pode acessar. */
export function NavSearch({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { modules } = usePermissions();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const allowed = MENU_ITEMS.filter((item) => canAccessModule(moduleForPath(item.href), modules));
  const results = searchNav([...allowed, ...EXTRA], query);
  const index = Math.min(selected, results.length - 1);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const go = (item: NavItem | undefined) => {
    if (!item) return;
    onClose();
    router.push(item.href);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); }
    else if (event.key === "ArrowDown") { event.preventDefault(); setSelected(results.length ? (index + 1) % results.length : 0); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setSelected(results.length ? (index - 1 + results.length) % results.length : 0); }
    else if (event.key === "Enter") { event.preventDefault(); go(results[index]); }
  };

  return (
    <EntityDialog
      titleId="nav-search-title"
      title="Buscar tela"
      description="Digite o nome da tela"
      onClose={onClose}
      size="md"
      header={
        <label className="flex h-11 items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 focus-within:border-[#002187]">
          <Search className="h-4 w-4 shrink-0 text-[#002187]" />
          <input
            autoFocus
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="nav-search-list"
            aria-activedescendant={results[index] ? `nav-search-${index}` : undefined}
            aria-label="Buscar tela"
            placeholder="Para onde você quer ir?"
            autoComplete="off"
            value={query}
            onChange={(event) => { setQuery(event.target.value); setSelected(0); }}
            onKeyDown={onKeyDown}
            className="min-w-0 flex-1 bg-transparent text-base text-[#051647] outline-none placeholder:text-slate-500 sm:text-sm"
          />
        </label>
      }
    >
      <ul ref={listRef} id="nav-search-list" role="listbox" aria-label="Telas" className="space-y-0.5">
        {results.map((item, position) => {
          const Icon = item.icon;
          const active = position === index;
          const group = NAV_GROUPS.find((entry) => entry.hrefs.includes(item.href))?.label;
          return (
            <li
              key={item.href}
              id={`nav-search-${position}`}
              role="option"
              aria-selected={active}
              onMouseMove={() => { if (!active) setSelected(position); }}
              onClick={() => go(item)}
              className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm ${active ? "bg-[#051647] font-semibold text-white" : "text-[#34415e]"}`}
            >
              <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? "text-[#C4D600]" : "text-[#58657c]"}`} />
              <span className="min-w-0 flex-1 truncate">{item.title}</span>
              {group && <span className={`shrink-0 text-xs font-normal ${active ? "text-white/70" : "text-slate-500"}`}>{group}</span>}
              {active && <CornerDownLeft aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-white/70" />}
            </li>
          );
        })}
        {results.length === 0 && <li className="px-3 py-10 text-center text-sm text-slate-500">Nenhuma tela com esse nome. Tente outra palavra.</li>}
      </ul>
    </EntityDialog>
  );
}
