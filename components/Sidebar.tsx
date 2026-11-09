"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { usePermissions } from "@/hooks/usePermissions";
import { moduleForPath } from "@/lib/permissions";
import { IconeAjustes, IconeChat, IconeFila, IconeInicio, IconePessoas } from "@/components/kit/icones";
import {
  Kanban,
  Layers,
  Store,
  FileText,
  Award,
  UserCog,
  ChevronDown,
  Megaphone,
  LogOut,
  User as UserIcon,
  ShieldCheck,
  KeyRound,
  TrendingUp,
  Target,
  Building2,
} from "lucide-react";

/* Item de navegação no estilo do kit Avodah: fundo "ghost" do acento e filete à esquerda quando ativo. */
const NAV_BASE = "group relative flex w-full items-center rounded-[10px] font-medium transition-colors duration-150 cursor-pointer";
const NAV_ACTIVE = "bg-av-acento-ghost text-av-acento before:absolute before:-left-3 before:top-2 before:bottom-2 before:w-[3px] before:rounded-r-[3px] before:bg-av-acento before:content-['']";
const NAV_IDLE = "text-av-muted hover:bg-av-surface hover:text-av-ink";

export function Sidebar({ collapsed }: { collapsed?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const isCollapsed = collapsed ?? false;
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const { data: session } = authClient.useSession();
  const { modules } = usePermissions();
  const canAccess = (href: string) => {
    const key = moduleForPath(href);
    return key === null || modules?.[key] === true;
  };

  const userName = session?.user?.name ?? "Usuário";
  const userEmail = session?.user?.email ?? "";
  const userInitials = userName
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setIsProfileMenuOpen(false);
      }
    }
    if (isProfileMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isProfileMenuOpen]);

  async function handleLogout() {
    await authClient.signOut({
      fetchOptions: {
        onSuccess: () => {
          router.push("/login");
        },
      },
    });
  }

  const menuItems = [
    { title: "Painel", href: "/painel", icon: IconeInicio },
    { title: "Pipelines", href: "/", icon: Kanban },
    { title: "Contatos & Clientes", href: "/contatos", icon: IconePessoas },
    { title: "Segmentos", href: "/segmentos", icon: Layers },
    { title: "Atendimento", href: "/chat", icon: IconeChat },
    { title: "Filas", href: "/filas", icon: IconeFila },
    { title: "Lojas", href: "/lojas", icon: Store },
    { title: "Campanhas", href: "/campanhas", icon: Megaphone },
    { title: "Modelos de mensagem", href: "/modelos", icon: FileText },
    { title: "Pesquisas NPS", href: "/nps", icon: Award },
    { title: "Usuários", href: "/usuarios", icon: UserCog },
    { title: "Cargos", href: "/cargos", icon: ShieldCheck },
    { title: "Permissões", href: "/permissoes", icon: KeyRound },
    { title: "Configurações", href: "/configuracoes", icon: IconeAjustes },
  ];

  const byHref = (href: string) => menuItems.find((item) => item.href === href)!;

  const navGroups = [
    { id: "vendas", label: "Vendas", icon: TrendingUp, items: [byHref("/"), byHref("/contatos"), byHref("/segmentos"), byHref("/chat"), byHref("/filas")] },
    { id: "marketing", label: "Marketing", icon: Target, items: [byHref("/campanhas"), byHref("/modelos"), byHref("/nps")] },
    { id: "gestao", label: "Gestão", icon: Building2, items: [byHref("/lojas"), byHref("/usuarios"), byHref("/cargos"), byHref("/permissoes")] },
  ]
    .map((group) => ({ ...group, items: group.items.filter((item) => canAccess(item.href)) }))
    .filter((group) => group.items.length > 0);

  const activeGroupId = navGroups.find((group) => group.items.some((item) => item.href === pathname))?.id;
  const isGroupExpanded = (id: string) => expandedGroups[id] ?? id === activeGroupId;
  const toggleGroup = (id: string) => setExpandedGroups((groups) => ({ ...groups, [id]: !isGroupExpanded(id) }));

  const topLink = (href: string, extra = "") => {
    if (!canAccess(href)) return null;
    const item = byHref(href);
    const Icon = item.icon;
    const isActive = pathname === item.href;
    return (
      <Link
        href={item.href}
        title={isCollapsed ? item.title : undefined}
        aria-label={isCollapsed ? item.title : undefined}
        className={`${NAV_BASE} py-2.5 text-[13.5px] ${isCollapsed ? "justify-center px-0" : "gap-[11px] px-3"} ${isActive ? NAV_ACTIVE : NAV_IDLE} ${extra}`}
      >
        <Icon className="h-[17px] w-[17px] shrink-0" />
        <span className={`truncate transition-opacity duration-200 ${isCollapsed ? "w-0 opacity-0" : "opacity-100"}`}>{item.title}</span>
      </Link>
    );
  };

  return (
    <aside
      className={`sticky top-4 relative z-30 hidden h-[calc(100dvh-2rem)] shrink-0 flex-col overflow-visible rounded-[20px] border border-av-line bg-av-sunken shadow-[var(--av-shadow)] transition-[width] duration-200 ease-out lg:flex ${isCollapsed ? "w-20" : "w-[248px]"}`}
    >
      <div className="flex h-full flex-col">
        <div className={`flex h-[76px] shrink-0 items-center ${isCollapsed ? "justify-center px-0" : "px-[22px]"}`}>
          {isCollapsed ? (
            <img src="/brand/icon.png" alt="Avodah" className="h-10 w-10 rounded-xl object-contain" />
          ) : (
            <>
              <img src="/brand/avodah-logo-escura.png" alt="Avodah Optical" className="h-[34px] w-auto object-contain dark:hidden" />
              <img src="/brand/avodah-logo.png" alt="Avodah Optical" className="hidden h-[34px] w-auto object-contain dark:block" />
            </>
          )}
        </div>

        <nav aria-label="Navegação principal" className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
          {topLink("/painel")}

          {navGroups.map((group) => {
            const expanded = isGroupExpanded(group.id);
            const groupActive = group.items.some((item) => item.href === pathname);
            const GroupIcon = group.icon;
            if (isCollapsed) {
              return (
                <button
                  key={group.id}
                  type="button"
                  title={group.label}
                  onClick={() => toggleGroup(group.id)}
                  className={`${NAV_BASE} justify-center py-2.5 ${groupActive ? "text-av-acento" : NAV_IDLE}`}
                >
                  <GroupIcon className="h-[17px] w-[17px]" />
                </button>
              );
            }
            return (
              <div key={group.id}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => toggleGroup(group.id)}
                  className="mono flex w-full items-center gap-2 px-3 pb-1.5 pt-3.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-av-faint transition-colors hover:text-av-muted cursor-pointer"
                >
                  <span className="flex-1 text-left">{group.label}</span>
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${expanded ? "rotate-180" : ""}`} />
                </button>
                <div
                  aria-hidden={!expanded}
                  className={`grid transition-[grid-template-rows] duration-300 ease-in-out motion-reduce:transition-none ${expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
                >
                  <div className="min-h-0 space-y-0.5 overflow-hidden">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const itemActive = pathname === item.href;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          tabIndex={expanded ? undefined : -1}
                          className={`${NAV_BASE} gap-[11px] px-3 py-[9px] text-[13.5px] ${itemActive ? NAV_ACTIVE : NAV_IDLE}`}
                        >
                          <Icon className="h-[17px] w-[17px] shrink-0" />
                          <span className="truncate">{item.title}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}

          {!isCollapsed && canAccess("/configuracoes") && (
            <div className="mono px-3 pb-1.5 pt-3.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-av-faint">Sistema</div>
          )}
          {topLink("/configuracoes")}
        </nav>

        <div className="p-3">
          <div ref={profileMenuRef} className="relative">
            {isProfileMenuOpen && (
              <div
                role="menu"
                aria-label="Menu do usuário"
                className={`notification-dropdown-enter absolute z-40 mb-2 min-w-[210px] rounded-xl border border-av-line bg-av-elevated p-1.5 shadow-[var(--av-pop)] ${
                  isCollapsed ? "bottom-0 left-full ml-2" : "bottom-full left-0 right-0"
                }`}
              >
                <div className="px-3 py-2">
                  <p className="truncate text-[13px] font-semibold text-av-ink">{userName}</p>
                  <p className="truncate text-[11.5px] text-av-faint">{userEmail}</p>
                </div>
                <div className="my-1 border-t border-av-line" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsProfileMenuOpen(false);
                    router.push("/perfil");
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-av-ink-soft transition hover:bg-av-sunken hover:text-av-ink cursor-pointer"
                >
                  <UserIcon className="h-4 w-4 text-av-faint" />
                  Meu perfil
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-av-critical transition hover:bg-av-critical-ghost cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                  Sair
                </button>
              </div>
            )}
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={isProfileMenuOpen}
              title={isCollapsed ? userName : undefined}
              onClick={() => setIsProfileMenuOpen((open) => !open)}
              className={`flex w-full items-center rounded-xl border border-av-line bg-av-surface p-2.5 transition hover:border-av-line-strong cursor-pointer ${
                isCollapsed ? "justify-center" : "gap-2.5 text-left"
              }`}
            >
              <span className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-av-acento to-av-acento-2 text-xs font-semibold text-av-on-acento">
                {userInitials}
                <span className="absolute -bottom-px -right-px h-[9px] w-[9px] rounded-full border-2 border-av-surface bg-av-positive" />
              </span>
              {!isCollapsed && (
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold leading-tight text-av-ink">{userName}</span>
                  <span className="block truncate text-[11.5px] text-av-faint">{userEmail}</span>
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
