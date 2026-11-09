"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Kanban,
  Tags,
  Store,
  Megaphone,
  FileText,
  Award,
  UserCog,
  Shield,
  KeyRound,
  X,
} from "lucide-react";
import { IconeAjustes, IconeChat, IconeFila, IconeInicio, IconePessoas } from "@/components/kit/icones";

interface TabDef {
  id: string;
  label: string;
  href: string;
  icon: React.ElementType;
}

const TABS: TabDef[] = [
  { id: "painel", label: "Painel", href: "/painel", icon: IconeInicio },
  { id: "pipelines", label: "Pipelines", href: "/", icon: Kanban },
  { id: "contatos", label: "Contatos", href: "/contatos", icon: IconePessoas },
  { id: "segmentos", label: "Segmentos", href: "/segmentos", icon: Tags },
  { id: "lojas", label: "Lojas", href: "/lojas", icon: Store },
  { id: "campanhas", label: "Campanhas", href: "/campanhas", icon: Megaphone },
  { id: "modelos", label: "Modelos", href: "/modelos", icon: FileText },
  { id: "nps", label: "NPS", href: "/nps", icon: Award },
  { id: "usuarios", label: "Usuários", href: "/usuarios", icon: UserCog },
  { id: "cargos", label: "Cargos", href: "/cargos", icon: Shield },
  { id: "permissoes", label: "Permissões", href: "/permissoes", icon: KeyRound },
  { id: "chat", label: "Atendimento", href: "/chat", icon: IconeChat },
  { id: "filas", label: "Filas", href: "/filas", icon: IconeFila },
  { id: "configuracoes", label: "Configurações", href: "/configuracoes", icon: IconeAjustes },
];

const STORAGE_KEY = "crm_tabs";

function readTabs(): { active: string; open: string[] } {
  const fallback = { active: "painel", open: ["painel"] };
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as { active?: unknown; open?: unknown };
    if (!parsed || !Array.isArray(parsed.open)) return fallback;
    const ids = TABS.map((t) => t.id);
    const open = [...new Set(parsed.open.filter((id): id is string => typeof id === "string" && ids.includes(id)))];
    const active = typeof parsed.active === "string" && open.includes(parsed.active) ? parsed.active : open[0] ?? "";
    return { active, open };
  } catch {
    return fallback;
  }
}

function getTabIdFromPath(pathname: string): string | null {
  for (const tab of TABS) {
    if (tab.href === "/" && pathname === "/") return tab.id;
    if (tab.href !== "/" && pathname.startsWith(tab.href)) return tab.id;
  }
  return null;
}

export function TabSystem() {
  const pathname = usePathname();
  const [active, setActive] = useState(() => readTabs().active);
  const [open, setOpen] = useState<string[]>(() => readTabs().open);

  useEffect(() => {
    const tabId = getTabIdFromPath(pathname);
    if (tabId && tabId !== active) {
      setActive(tabId);
      if (!open.includes(tabId)) {
        setOpen((prev) => [...prev, tabId]);
      }
    }
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ active, open }));
    } catch { /* ignore */ }
  }, [active, open]);

  const closeTab = (id: string) => {
    const idx = open.indexOf(id);
    const next = open.filter((t) => t !== id);
    setOpen(next);
    if (active === id) {
      const newActive = next[Math.max(idx - 1, 0)] ?? "";
      setActive(newActive);
      const tab = TABS.find((t) => t.id === newActive);
      if (tab) window.location.href = tab.href;
    }
  };

  const activateTab = (id: string) => {
    setActive(id);
    if (!open.includes(id)) {
      setOpen((prev) => [...prev, id]);
    }
  };

  return (
    <div className="flex h-full min-w-0 flex-1 items-end gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {open.map((id) => {
        const tab = TABS.find((t) => t.id === id);
        if (!tab) return null;
        const isActive = id === active;
        const Icon = tab.icon;
        return (
          <div
            key={id}
            className={`group relative mb-[-1px] flex h-10 w-40 min-w-40 max-w-40 shrink-0 items-center justify-between gap-2 rounded-t-[10px] border px-3 text-[13px] font-medium whitespace-nowrap transition-[background-color,color,opacity] ${
              isActive
                ? "z-10 border-av-line border-b-av-canvas bg-av-canvas text-av-ink after:absolute after:inset-x-3 after:top-0 after:h-[2px] after:rounded-b-full after:bg-av-acento after:content-['']"
                : "border-transparent text-av-muted hover:bg-av-sunken hover:text-av-ink"
            } cursor-grab`}
          >
            <Link
              href={tab.href}
              onClick={() => activateTab(id)}
              className="flex h-full min-w-0 flex-1 items-center gap-2 cursor-pointer hover:cursor-pointer"
            >
              <Icon className={`h-[16px] w-[16px] shrink-0 ${isActive ? "text-av-acento" : "text-av-faint"}`} />
              <span className="truncate" title={tab.label}>{tab.label}</span>
            </Link>
            <button
              type="button"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); closeTab(id); }}
              aria-label={`Fechar ${tab.label}`}
              title={`Fechar ${tab.label}`}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-av-faint hover:cursor-pointer hover:bg-av-line hover:text-av-ink"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
}