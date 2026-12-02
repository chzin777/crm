"use client";
import { attentionLabel, useChatAttention } from "@/lib/chat/use-attention";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "motion/react";
import { authClient } from "@/lib/auth-client";
import { usePermissions } from "@/hooks/usePermissions";
import { canAccessModule, moduleForPath } from "@/lib/permissions";
import { PresenceSelector } from "@/components/PresenceSelector";
import { ChevronDown, LogOut, User as UserIcon, BookOpen } from "lucide-react";
import { MENU_ITEMS, NAV_GROUPS, TOP_ITEMS, activeNavHref } from "@/components/nav-items";

const ITEM_ACTIVE = "bg-[#051647]/[0.07] text-[#051647] dark:bg-white/10 dark:text-[#C4D600]";
const ICON_ACTIVE = "text-[#051647] dark:text-[#C4D600]";
const ICON_IDLE = "text-[#8992a4] group-hover:text-[#58657c] dark:text-slate-500 dark:group-hover:text-slate-300";

/** `mobile`: mesma navegação dentro da gaveta do celular (sempre expandida; o status fica no cabeçalho do celular). */
export function Sidebar({ collapsed, mobile = false }: { collapsed?: boolean; mobile?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const isCollapsed = mobile ? false : (collapsed ?? false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const { data: session } = authClient.useSession();
  const { modules } = usePermissions();
  const canAccess = (href: string) => canAccessModule(moduleForPath(href), modules);
  // Contador do "Atendimento": fila aguardando + meus atendimentos com não lidas, em tempo real em qualquer página.
  const attention = useChatAttention(canAccess("/chat"));
  const chatCount = attention?.count ?? 0;
  const chatCountTitle = attention ? `${attention.waiting} aguardando na fila · ${attention.mine} dos seus atendimentos com mensagem não lida` : "";
  const countBadge = (extra: string) => (
    <span title={chatCountTitle} aria-label={`${chatCount} conversas aguardando resposta`} className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[#F7915E] px-1 text-[10px] font-bold leading-none text-white tabular-nums shadow-sm ${extra}`}>
      {attentionLabel(chatCount)}
    </span>
  );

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

  const menuItems = MENU_ITEMS;

  const byHref = (href: string) => menuItems.find((item) => item.href === href)!;

  // Grupos por domínio (components/nav-items.ts), só com o que o perfil pode acessar.
  const navGroups = NAV_GROUPS
    .map((group) => ({ ...group, items: group.hrefs.map(byHref).filter((item) => item && canAccess(item.href)) }))
    .filter((group) => group.items.length > 0);

  // Item ativo = o mais específico para a rota atual (inclui subrotas, ex.: /vendas/metas/123).
  const activeHref = activeNavHref(pathname);
  const activeGroupId = navGroups.find((group) => group.items.some((item) => item.href === activeHref))?.id;
  const isGroupExpanded = (id: string) => expandedGroups[id] ?? id === activeGroupId;
  const toggleGroup = (id: string) => setExpandedGroups((groups) => ({ ...groups, [id]: !isGroupExpanded(id) }));

  return (
    <aside
      className={mobile
        ? "flex h-full w-full flex-col overflow-hidden bg-white dark:bg-[#051647]"
        : `sticky top-4 relative z-30 hidden h-[calc(100vh-2rem)] compact:top-2 compact:h-[calc(100vh-1rem)] shrink-0 flex-col overflow-visible rounded-2xl border border-[#e2e6ee] bg-white shadow-sm transition-[width] duration-200 ease-out lg:flex dark:border-slate-800 dark:bg-[#051647] ${isCollapsed ? "w-20" : "w-52 2xl:w-64 laptop:w-52"}`}
    >
      <div className="flex h-full flex-col text-[#47536a] dark:text-slate-300">
        {/* Header da logo — igual ao ecommerce */}
        <div className={`relative z-10 flex h-24 shrink-0 items-center justify-center compact:h-16 border-b border-[#e2e6ee] dark:border-slate-800 ${isCollapsed ? "px-0" : "px-5"}`}>
          {isCollapsed ? (
            <img src="/logos/logo-no-text.png" alt="Óticas Brasil" className="h-20 w-20 rounded-full object-contain compact:h-12 compact:w-12" />
          ) : (
            <img src="/logos/principal-logo.png" alt="Óticas Brasil" className="h-[180px] w-auto object-contain" />
          )}
        </div>

        {!isCollapsed && (
          <div className="px-5 pb-2 pt-6 compact:pt-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#a0a8b6] dark:text-slate-500">Workspace</div>
        )}

        <nav aria-label="Navegação principal" className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
          {/* Painel (overview) */}
          {TOP_ITEMS.filter((href) => canAccess(href)).map((href) => {
            const item = byHref(href);
            const Icon = item.icon;
            const isActive = activeHref === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                title={isCollapsed ? item.title : undefined}
                aria-label={isCollapsed ? item.title : undefined}
                className={`group flex w-full items-center rounded-lg py-2.5 compact:py-1.5 text-[13px] font-medium transition-colors cursor-pointer hover:cursor-pointer ${
                  isCollapsed ? "justify-center px-0" : "gap-3 px-3"
                } ${
                  isActive ? ITEM_ACTIVE : "text-[#68748a] hover:bg-[#f7f8fa] hover:text-[#142344] dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-white"
                }`}
              >
                <Icon className={`h-5 w-5 shrink-0 transition-colors ${isActive ? ICON_ACTIVE : ICON_IDLE}`} />
                <span className={`truncate transition-opacity duration-200 ${isCollapsed ? "w-0 opacity-0" : "opacity-100"}`}>{item.title}</span>
              </Link>
            );
          })}

          {/* Grupos de navegação */}
          {navGroups.map((group) => {
            const expanded = isGroupExpanded(group.id);
            const groupActive = group.id === activeGroupId;
            const GroupIcon = group.icon;
            return (
              <div key={group.id} className="pt-1">
                <button
                  type="button"
                  aria-expanded={expanded}
                  title={isCollapsed ? group.label : undefined}
                  aria-label={isCollapsed ? group.label : undefined}
                  onClick={() => toggleGroup(group.id)}
                  className={`group flex w-full items-center justify-start rounded-lg py-2.5 compact:py-1.5 text-[13px] font-medium transition-colors cursor-pointer hover:cursor-pointer ${
                    isCollapsed ? "justify-center px-0" : "gap-3 px-3"
                  } ${
                    groupActive ? "text-[#051647] dark:text-[#C4D600]" : "text-[#68748a] hover:bg-[#f7f8fa] hover:text-[#142344] dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-white"
                  }`}
                >
                  <span className="relative shrink-0">
                    <GroupIcon className={`h-5 w-5 shrink-0 transition-colors ${groupActive ? ICON_ACTIVE : ICON_IDLE}`} />
                    {/* Recolhida: o "Atendimento" não aparece, então o contador fica no canto do ícone do grupo. */}
                    {isCollapsed && chatCount > 0 && group.items.some((item) => item.href === "/chat") && countBadge("absolute -right-2.5 -top-2 ring-2 ring-white dark:ring-slate-900")}
                  </span>
                  <span className={`truncate text-left transition-[opacity,width,flex] duration-200 ${isCollapsed ? "w-0 flex-none overflow-hidden opacity-0" : "min-w-0 flex-1 opacity-100"}`}>{group.label}</span>
                  {!isCollapsed && !expanded && chatCount > 0 && group.items.some((item) => item.href === "/chat") && countBadge("")}
                  <ChevronDown className={`h-4 w-4 shrink-0 text-[#929bad] transition-[transform,opacity,width] duration-200 ${expanded ? "rotate-180" : ""} ${isCollapsed ? "w-0 overflow-hidden opacity-0" : "opacity-100"}`} />
                </button>
                {/* Recolhida: o grupo aberto mostra os itens só com ícone (tooltip com o nome), sem perder acesso a nenhuma rota. */}
                {isCollapsed && expanded && (
                  <div className="mx-auto mt-0.5 flex w-11 flex-col items-center gap-0.5 rounded-xl bg-[#f7f8fa] py-1 dark:bg-white/5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const itemActive = activeHref === item.href;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          title={item.title}
                          aria-label={item.title}
                          aria-current={itemActive ? "page" : undefined}
                          className={`group relative grid h-9 w-9 cursor-pointer place-items-center rounded-lg transition-colors ${itemActive ? ITEM_ACTIVE : "text-slate-400 hover:bg-white hover:text-[#142344] dark:text-slate-500 dark:hover:bg-white/10 dark:hover:text-white"}`}
                        >
                          <Icon className={`h-4 w-4 ${itemActive ? ICON_ACTIVE : ""}`} />
                          {item.href === "/chat" && chatCount > 0 && <span aria-hidden="true" className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[#F7915E]" />}
                        </Link>
                      );
                    })}
                  </div>
                )}
                {!isCollapsed && (
                  <div
                    aria-hidden={!expanded}
                    className={`grid transition-[grid-template-rows] duration-300 ease-in-out motion-reduce:transition-none ${
                      expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
                    }`}
                  >
                    <div className="min-h-0 overflow-hidden">
                      <div className={`ml-8 transition-[opacity,transform,margin] duration-200 ease-out motion-reduce:transition-none ${
                        expanded ? "mt-0.5 translate-y-0 pb-0 opacity-100" : "-translate-y-1 pb-0 opacity-0"
                      }`}>
                        <div className="relative space-y-0.5">
                          <span aria-hidden="true" className="pointer-events-none absolute bottom-[18px] left-0 top-[18px] border-l border-[#d8dee8] dark:border-slate-700" />
                          {group.items.map((item) => {
                            const Icon = item.icon;
                            const itemActive = activeHref === item.href;
                            return (
                              <div key={item.href} className="relative pl-3">
                                <span
                                  aria-hidden="true"
                                  className="pointer-events-none absolute -left-0 top-[calc(50%-8px)] h-2 w-3 rounded-bl-[7px] border-b border-l border-[#d8dee8] dark:border-slate-700"
                                />
                                <Link
                                  href={item.href}
                                  title={item.label && item.label !== item.title ? item.title : undefined}
                                  aria-current={itemActive ? "page" : undefined}
                                  tabIndex={expanded ? undefined : -1}
                                  className={`group flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs text-left font-medium transition-colors duration-150 cursor-pointer hover:cursor-pointer ${
                                    itemActive
                                      ? ITEM_ACTIVE
                                      : "text-[#818b9d] hover:bg-[#f7f8fa] hover:text-[#34415e] dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-white"
                                  }`}
                                >
                                  <Icon className={`h-4 w-4 shrink-0 transition-colors ${itemActive ? ICON_ACTIVE : "text-slate-400 group-hover:text-current dark:text-slate-500"}`} />
                                  <span className="min-w-0 flex-1 truncate">{item.label ?? item.title}</span>
                                  {item.href === "/chat" && chatCount > 0 && countBadge("ml-auto")}
                                </Link>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {/* Manual do sistema: liberado para todos */}
          <div aria-hidden="true" className="mx-3 my-2 border-t border-[#e2e6ee] dark:border-slate-800" />
          <Link
            href="/manual"
            title={isCollapsed ? "Manual do sistema" : undefined}
            aria-label={isCollapsed ? "Manual do sistema" : undefined}
            className={`group mt-1 flex w-full items-center rounded-lg py-2.5 compact:py-1.5 text-[13px] font-medium transition-colors cursor-pointer hover:cursor-pointer ${
              isCollapsed ? "justify-center px-0" : "gap-3 px-3"
            } ${
              pathname === "/manual" ? ITEM_ACTIVE : "text-[#68748a] hover:bg-[#f7f8fa] hover:text-[#142344] dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-white"
            }`}
          >
            <BookOpen className={`h-5 w-5 shrink-0 transition-colors ${pathname === "/manual" ? ICON_ACTIVE : ICON_IDLE}`} />
            <span className={`truncate transition-opacity duration-200 ${isCollapsed ? "w-0 opacity-0" : "opacity-100"}`}>Manual do sistema</span>
          </Link>
        </nav>

        {/* Footer: perfil + ver site */}
        <div className={`border-t border-[#e2e6ee] p-4 dark:border-slate-800 ${isCollapsed ? "space-y-3" : "space-y-2"}`}>
          {!mobile && <PresenceSelector collapsed={isCollapsed} />}
          <div ref={profileMenuRef} className="relative">
            {isProfileMenuOpen && (
              <div
                role="menu"
                aria-label="Menu do usuário"
                className={`absolute z-40 mb-2 min-w-[200px] rounded-xl border border-[#e5e8ee] bg-white p-1.5 shadow-[0_8px_24px_rgba(20,35,68,0.14)] dark:border-slate-700 dark:bg-[#07194f] ${
                  isCollapsed ? "bottom-0 left-full ml-2" : "bottom-full left-0 right-0"
                }`}
              >
                <div className="px-3 py-2">
                  <p className="truncate text-[12px] font-bold text-[#34415e] dark:text-white">{userName}</p>
                  <p className="truncate text-[11px] text-[#929bad] dark:text-slate-400">{userEmail}</p>
                </div>
                <div className="my-1 border-t border-[#edf0f5] dark:border-slate-700" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsProfileMenuOpen(false);
                    router.push("/perfil");
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12px] text-left font-medium text-[#47536a] transition hover:cursor-pointer hover:bg-[#f5f7fb] hover:text-[#142344] dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
                >
                  <UserIcon className="h-[17px] w-[17px] text-[#8992a4]" />
                  Meu Perfil
                </button>
                <div className="my-1 border-t border-[#edf0f5] dark:border-slate-700" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12px] text-left font-medium text-[#b54747] transition hover:cursor-pointer hover:bg-red-50 dark:hover:bg-red-950/30"
                >
                  <LogOut className="h-[17px] w-[17px]" />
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
              className={`flex w-full items-center rounded-lg px-2 py-2 transition hover:cursor-pointer hover:bg-[#f7f8fa] dark:hover:bg-white/5 ${
                isCollapsed ? "justify-center" : "gap-3 text-left"
              }`}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#061748] text-xs font-bold text-white dark:bg-[#C4D600] dark:text-[#051647]">
                {userInitials}
              </span>
              {!isCollapsed && (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-bold text-[#34415e] leading-tight dark:text-white">{userName}</span>
                    <span className="block truncate text-[11px] text-[#929bad] dark:text-slate-400">{userEmail}</span>
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}