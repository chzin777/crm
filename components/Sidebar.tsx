"use client";
import { attentionLabel, useChatAttention } from "@/lib/chat/use-attention";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useRef, useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { usePermissions } from "@/hooks/usePermissions";
import { canAccessModule, moduleForPath } from "@/lib/permissions";
import { updateSidebarPrefs, useSidebarPrefs } from "@/lib/sidebar-prefs";
import { PresenceSelector } from "@/components/PresenceSelector";
import { SidebarFlyout, type FlyoutAnchor } from "@/components/SidebarFlyout";
import { ChevronDown, LogOut, User as UserIcon, BookOpen, Search } from "lucide-react";
import { MENU_ITEMS, NAV_GROUPS, TOP_ITEMS, activeNavHref, menuButtons } from "@/components/nav-items";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#C4D600]";
const ITEM_ACTIVE = "bg-[#C4D600] text-[#051647]";
const ITEM_IDLE = "text-white/80 hover:bg-white/10 hover:text-white";

/** `mobile`: mesma navegação dentro da gaveta do celular (sempre expandida; o status fica no cabeçalho do celular). */
export function Sidebar({ collapsed, mobile = false, onSearch }: { collapsed?: boolean; mobile?: boolean; onSearch?: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const isCollapsed = mobile ? false : (collapsed ?? false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const { groups: expandedGroups } = useSidebarPrefs();
  const [flyout, setFlyout] = useState<FlyoutAnchor | null>(null);
  const flyoutTimer = useRef<number | undefined>(undefined);
  const flyoutTrigger = useRef<HTMLButtonElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const { data: session } = authClient.useSession();
  const { modules } = usePermissions();
  const canAccess = (href: string) => canAccessModule(moduleForPath(href), modules);
  // Contador do "Atendimento": fila aguardando + meus atendimentos com não lidas, em tempo real em qualquer página.
  const attention = useChatAttention(canAccess("/chat") || canAccess("/instagram"));
  const directCount = attention?.instagram ?? 0;
  const directBadge = directCount > 0 ? (
    <span title="Directs aguardando ou seus com mensagem não lida" aria-label={`${directCount} directs aguardando resposta`} className="ml-auto inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[#F7915E] px-1 text-[10px] font-bold leading-none text-[#051647] tabular-nums shadow-sm">
      {attentionLabel(directCount)}
    </span>
  ) : null;
  const chatCount = attention?.count ?? 0;
  const chatCountTitle = attention ? `${attention.waiting} aguardando na fila · ${attention.mine} dos seus atendimentos com mensagem não lida` : "";
  const countBadge = (extra: string) => (
    <span title={chatCountTitle} aria-label={`${chatCount} conversas aguardando resposta`} className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[#F7915E] px-1 text-[10px] font-bold leading-none text-[#051647] tabular-nums shadow-sm ${extra}`}>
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

  const byHref = (href: string) => MENU_ITEMS.find((item) => item.href === href)!;

  // Grupos por domínio (components/nav-items.ts), só com o que o perfil pode acessar.
  const navGroups = NAV_GROUPS
    .map((group) => ({ ...group, items: menuButtons(group.hrefs.map(byHref).filter((item) => item && canAccess(item.href))) }))
    .filter((group) => group.items.length > 0);

  // Item ativo = o mais específico para a rota atual (inclui subrotas, ex.: /vendas/metas/123).
  const activeHref = activeNavHref(pathname);
  const activeGroupId = navGroups.find((group) => group.items.some((item) => activeHref !== null && item.hrefs.includes(activeHref)))?.id;
  const isGroupExpanded = (id: string) => expandedGroups[id] ?? id === activeGroupId;
  const toggleGroup = (id: string) => {
    const open = !isGroupExpanded(id);
    updateSidebarPrefs((prefs) => ({ ...prefs, groups: { ...prefs.groups, [id]: open } }));
  };

  // Foi para uma tela de um grupo que tinha deixado fechado: reabre, para a tela atual ficar visível no menu.
  const lastGroup = useRef(activeGroupId);
  useEffect(() => {
    if (!activeGroupId || lastGroup.current === activeGroupId) return;
    lastGroup.current = activeGroupId;
    updateSidebarPrefs((prefs) => (prefs.groups[activeGroupId] === false ? { ...prefs, groups: { ...prefs.groups, [activeGroupId]: true } } : prefs));
  }, [activeGroupId]);

  // Painel do menu recolhido: abre ao passar o mouse, no toque ou no teclado; a folga evita fechar no caminho até ele.
  const keepFlyout = () => window.clearTimeout(flyoutTimer.current);
  const leaveFlyout = () => {
    keepFlyout();
    flyoutTimer.current = window.setTimeout(() => setFlyout(null), 180);
  };
  const openFlyout = (id: string, trigger: HTMLButtonElement, focus: boolean) => {
    keepFlyout();
    const rect = trigger.getBoundingClientRect();
    flyoutTrigger.current = trigger;
    setFlyout({ id, top: rect.top, left: rect.right, focus });
  };
  const closeFlyout = useCallback((returnFocus: boolean) => {
    window.clearTimeout(flyoutTimer.current);
    setFlyout(null);
    if (returnFocus) flyoutTrigger.current?.focus();
  }, []);
  useEffect(() => () => window.clearTimeout(flyoutTimer.current), []);
  const flyoutGroup = isCollapsed && flyout ? navGroups.find((group) => group.id === flyout.id) : undefined;

  return (
    <aside
      className={mobile
        ? "flex h-full w-full flex-col overflow-hidden bg-[#051647]"
        : `sticky top-4 relative z-30 hidden h-[calc(100vh-2rem)] compact:top-2 compact:h-[calc(100vh-1rem)] shrink-0 flex-col overflow-visible rounded-2xl bg-[#051647] shadow-sm transition-[width] duration-200 ease-out lg:flex ${isCollapsed ? "w-20" : "w-56 2xl:w-64 laptop:w-56"}`}
    >
      <div className="flex h-full flex-col text-white/80">
        <div className={`relative z-10 flex h-24 shrink-0 items-center justify-center overflow-hidden compact:h-16 ${isCollapsed ? "px-0" : "px-5"}`}>
          {isCollapsed ? (
            // Só o olho da logo branca, recortado do arquivo completo.
            <span role="img" aria-label="Óticas Brasil" className="h-8 w-14 bg-no-repeat" style={{ backgroundImage: "url(/logos/principal-logo-white.png)", backgroundSize: "210px 210px", backgroundPosition: "-77px -73px" }} />
          ) : (
            <img src="/logos/principal-logo-white.png" alt="Óticas Brasil" className="h-[180px] w-auto max-w-none object-contain compact:h-[140px] compact:-translate-y-1" />
          )}
        </div>

        {onSearch && (
          <div className="shrink-0 px-3 pb-3">
            <button
              type="button"
              onClick={onSearch}
              title="Buscar tela (Ctrl+K)"
              aria-label="Buscar tela"
              className={`flex h-10 w-full cursor-pointer items-center rounded-lg bg-white/10 text-[13px] text-white/80 transition-colors hover:bg-white/15 hover:text-white ${FOCUS} ${isCollapsed ? "justify-center" : "gap-2.5 px-3 text-left"}`}
            >
              <Search className="h-4 w-4 shrink-0" />
              {!isCollapsed && <span className="min-w-0 flex-1 truncate">Buscar tela</span>}
              {!isCollapsed && !mobile && <kbd className="shrink-0 font-sans text-[11px] font-medium text-white/60">Ctrl K</kbd>}
            </button>
          </div>
        )}

        <nav aria-label="Navegação principal" onScroll={() => { if (flyout) closeFlyout(false); }} className="flex-1 space-y-1 overflow-y-auto px-3 pb-4 [scrollbar-color:rgba(255,255,255,.25)_transparent] [scrollbar-width:thin]">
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
                className={`flex w-full items-center rounded-lg py-2.5 compact:py-2 text-[13px] font-semibold transition-colors cursor-pointer hover:cursor-pointer ${FOCUS} ${
                  isCollapsed ? "justify-center px-0" : "gap-3 px-3"
                } ${isActive ? ITEM_ACTIVE : ITEM_IDLE}`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                {!isCollapsed && <span className="truncate">{item.label ?? item.title}</span>}
              </Link>
            );
          })}

          {/* Grupos de navegação */}
          {navGroups.map((group) => {
            const expanded = isGroupExpanded(group.id);
            const groupActive = group.id === activeGroupId;
            const flyoutOpen = flyoutGroup?.id === group.id;
            const hasChat = group.items.some((item) => item.href === "/chat");
            const GroupIcon = group.icon;
            if (isCollapsed) {
              return (
                <button
                  key={group.id}
                  type="button"
                  data-flyout-trigger
                  aria-label={group.label}
                  aria-expanded={flyoutOpen}
                  onMouseEnter={(event) => openFlyout(group.id, event.currentTarget, false)}
                  onMouseLeave={leaveFlyout}
                  // Teclado (detail 0): o foco entra no painel; no toque ou mouse ele só abre.
                  onClick={(event) => openFlyout(group.id, event.currentTarget, event.detail === 0)}
                  className={`flex w-full cursor-pointer items-center justify-center rounded-lg py-2.5 transition-colors compact:py-2 ${FOCUS} ${groupActive ? ITEM_ACTIVE : flyoutOpen ? "bg-white/10 text-white" : ITEM_IDLE}`}
                >
                  <span className="relative shrink-0">
                    <GroupIcon className="h-5 w-5" />
                    {/* Recolhida: o "Atendimento" não aparece, então o contador fica no canto do ícone do grupo. */}
                    {chatCount > 0 && hasChat && countBadge("absolute -right-3 -top-2 ring-2 ring-[#051647]")}
                  </span>
                </button>
              );
            }
            return (
              <div key={group.id}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => toggleGroup(group.id)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 compact:py-2 text-[13px] font-semibold transition-colors cursor-pointer hover:cursor-pointer ${FOCUS} ${groupActive ? "text-white hover:bg-white/10" : ITEM_IDLE}`}
                >
                  <GroupIcon className={`h-5 w-5 shrink-0 ${groupActive ? "text-[#C4D600]" : ""}`} />
                  <span className="min-w-0 flex-1 truncate text-left">{group.label}</span>
                  {!expanded && chatCount > 0 && hasChat && countBadge("")}
                  <ChevronDown className={`h-4 w-4 shrink-0 text-white/60 transition-transform duration-200 ${expanded ? "rotate-180" : ""}`} />
                </button>
                <div
                  aria-hidden={!expanded}
                  className={`grid transition-[grid-template-rows] duration-300 ease-in-out motion-reduce:transition-none ${
                    expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
                  }`}
                >
                  <div className="min-h-0 overflow-hidden">
                    <div className={`space-y-0.5 pb-1 pl-4 pt-0.5 transition-opacity duration-200 ease-out motion-reduce:transition-none ${expanded ? "opacity-100" : "opacity-0"}`}>
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        const itemActive = activeHref !== null && item.hrefs.includes(activeHref);
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            title={item.label && item.label !== item.title ? item.title : undefined}
                            aria-current={itemActive ? "page" : undefined}
                            tabIndex={expanded ? undefined : -1}
                            className={`flex w-full items-center gap-2.5 rounded-lg py-2 pl-3 pr-1.5 text-[13px] text-left transition-colors duration-150 cursor-pointer hover:cursor-pointer ${FOCUS} ${itemActive ? `${ITEM_ACTIVE} font-medium` : `${ITEM_IDLE} font-normal`}`}
                          >
                            <Icon className="h-4 w-4 shrink-0" />
                            <span className="min-w-0 flex-1 truncate">{item.label ?? item.title}</span>
                            {item.href === "/chat" && chatCount > 0 && countBadge("ml-auto")}
                            {item.href === "/instagram" && directBadge}
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}

          {/* Manual do sistema: liberado para todos */}
          <div aria-hidden="true" className="mx-3 my-2 border-t border-white/15" />
          <Link
            href="/manual"
            title={isCollapsed ? "Manual do sistema" : undefined}
            aria-label={isCollapsed ? "Manual do sistema" : undefined}
            aria-current={pathname === "/manual" ? "page" : undefined}
            className={`flex w-full items-center rounded-lg py-2.5 compact:py-2 text-[13px] font-semibold transition-colors cursor-pointer hover:cursor-pointer ${FOCUS} ${
              isCollapsed ? "justify-center px-0" : "gap-3 px-3"
            } ${pathname === "/manual" ? ITEM_ACTIVE : ITEM_IDLE}`}
          >
            <BookOpen className="h-5 w-5 shrink-0" />
            {!isCollapsed && <span className="truncate">Manual do sistema</span>}
          </Link>
        </nav>

        {flyoutGroup && flyout && (
          <SidebarFlyout
            anchor={flyout}
            label={flyoutGroup.label}
            items={flyoutGroup.items}
            activeHref={activeHref}
            badge={(item) => (item.href === "/chat" && chatCount > 0 ? countBadge("ml-auto") : item.href === "/instagram" ? directBadge : null)}
            onEnter={keepFlyout}
            onLeave={leaveFlyout}
            onClose={closeFlyout}
          />
        )}

        {/* Footer: status e perfil */}
        <div className={`border-t border-white/15 p-3 ${isCollapsed ? "space-y-2" : "space-y-1"}`}>
          {!mobile && <PresenceSelector collapsed={isCollapsed} />}
          <div ref={profileMenuRef} className="relative">
            {isProfileMenuOpen && (
              <div
                role="menu"
                aria-label="Menu do usuário"
                className={`absolute z-40 mb-2 min-w-[200px] rounded-xl border border-[#e5e8ee] bg-white p-1.5 shadow-[0_8px_24px_rgba(20,35,68,0.14)] ${
                  isCollapsed ? "bottom-0 left-full ml-2" : "bottom-full left-0 right-0"
                }`}
              >
                <div className="px-3 py-2">
                  <p className="truncate text-[12px] font-bold text-[#34415e]">{userName}</p>
                  <p className="truncate text-[11px] text-[#68748a]">{userEmail}</p>
                </div>
                <div className="my-1 border-t border-[#edf0f5]" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsProfileMenuOpen(false);
                    router.push("/perfil");
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12px] text-left font-medium text-[#47536a] transition hover:cursor-pointer hover:bg-[#f5f7fb] hover:text-[#142344]"
                >
                  <UserIcon className="h-[17px] w-[17px] text-[#8992a4]" />
                  Meu Perfil
                </button>
                <div className="my-1 border-t border-[#edf0f5]" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12px] text-left font-medium text-[#b54747] transition hover:cursor-pointer hover:bg-red-50"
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
              aria-label={isCollapsed ? `Menu de ${userName}` : undefined}
              title={isCollapsed ? userName : undefined}
              onClick={() => setIsProfileMenuOpen((open) => !open)}
              className={`flex w-full items-center rounded-lg px-2 py-2 transition hover:cursor-pointer hover:bg-white/10 ${FOCUS} ${
                isCollapsed ? "justify-center" : "gap-3 text-left"
              }`}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-xs font-bold text-[#051647]">
                {userInitials}
              </span>
              {!isCollapsed && (
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-bold leading-tight text-white">{userName}</span>
                  <span className="block truncate text-[11px] text-white/65">{userEmail}</span>
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
