"use client";
import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { Sidebar } from "@/components/Sidebar";
import { SectionTabs } from "@/components/SectionTabs";
import { TabSystem } from "@/components/TabSystem";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { MobileBottomBar, MobileDrawer, MobileHeader, useIsDesktop } from "@/components/MobileNav";
import { NavSearch, useNavSearchShortcut } from "@/components/NavSearch";
import { updateSidebarPrefs, useSidebarPrefs } from "@/lib/sidebar-prefs";
import { usePermissions } from "@/hooks/usePermissions";
import { canAccessModule, homePathFor, moduleForPath } from "@/lib/permissions";

export function CrmShell({ children }: { children: React.ReactNode }) {
  // Recolhido ou aberto: fica como a pessoa deixou (guardado neste navegador).
  const { collapsed: sidebarCollapsed } = useSidebarPrefs();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const openMenu = useCallback(() => setMenuOpen(true), []);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const openSearch = useCallback(() => { setMenuOpen(false); setSearchOpen(true); }, []);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  useNavSearchShortcut(openSearch);
  const desktop = useIsDesktop();
  const pathname = usePathname();
  const { isLoading, modules } = usePermissions();
  const moduleKey = moduleForPath(pathname);
  // Enquanto modules estiver null (carregando ou falha), não bloquear — tratar como loading
  const allowed = modules === null || canAccessModule(moduleKey, modules);
  // Telas de atendimento: ocupam a altura toda, sem margem, e rolam por dentro.
  const isChat = pathname === "/chat" || pathname === "/instagram";
  const router = useRouter();
  // Tela sem permissão (ex.: /painel logo após o login): leva o usuário para a tela de entrada dele.
  const homePath = allowed ? null : homePathFor(modules);
  useEffect(() => {
    if (homePath && homePath !== pathname) router.replace(homePath);
  }, [homePath, pathname, router]);

  return (
    // Celular/tablet (< 1024 px): cabeçalho fixo + gaveta + barra inferior; desktop: sidebar e abas como antes.
    <div className="flex h-dvh flex-col overflow-x-hidden bg-[#f5f7fb] dark:bg-[#030d29]">
      <MobileHeader onMenu={openMenu} />
      <MobileDrawer open={menuOpen} onClose={closeMenu} onSearch={openSearch} />
      {searchOpen && <NavSearch onClose={closeSearch} />}
      <div className="flex min-h-0 w-full flex-1 items-start gap-0 overflow-hidden px-0 py-0 lg:py-4 lg:pl-6 lg:pr-4 2xl:pl-8 2xl:pr-6 lg:compact:py-2 laptop:pl-4 laptop:pr-3">
        {/* Sidebar — componente único com toggle integrado (só no desktop) */}
        {desktop && (
          <div className="relative hidden lg:block">
            <Sidebar collapsed={sidebarCollapsed} onSearch={openSearch} />
            <button
              type="button"
              onClick={() => updateSidebarPrefs((prefs) => ({ ...prefs, collapsed: !prefs.collapsed }))}
              aria-label={sidebarCollapsed ? "Expandir menu" : "Recolher menu"}
              title={sidebarCollapsed ? "Expandir menu" : "Recolher menu"}
              className="absolute -right-3.5 top-8 z-50 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full border border-[#e2e6ee] bg-white text-[#68748a] shadow-md transition-colors hover:bg-[#f2f4f8] hover:text-[#142344] cursor-pointer dark:border-slate-700 dark:bg-[#07194f] dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <ChevronRight className={`h-4 w-4 transition-transform duration-200 ${sidebarCollapsed ? "" : "rotate-180"}`} />
            </button>
          </div>
        )}

        {/* Main content area with tab strip */}
        <main className={`h-full min-w-0 flex-1 overflow-x-hidden ${isChat ? "overflow-hidden" : "overflow-y-auto [scrollbar-gutter:stable]"}`}>
          {/* Tab strip sticky — igual ao ecommerce admin: h-[92px], rounded-t-2xl, backdrop-blur (no celular o cabeçalho substitui) */}
          <div className="sticky top-0 z-20 hidden h-[92px] items-end gap-2 rounded-t-2xl border-b border-[#dfe3ea] bg-[#f1f3f7]/95 px-3 pt-4 backdrop-blur compact:h-14 compact:pt-2 laptop:h-14 laptop:pt-2 dark:border-slate-800 dark:bg-[#0a1a3e]/95 sm:px-6 lg:flex">
            <TabSystem />
          </div>
          {/* Page content */}
          <div className={`w-full ${isChat ? "h-full overflow-hidden p-0 lg:h-[calc(100%-92px)] lg:compact:h-[calc(100%-3.5rem)] laptop:h-[calc(100%-3.5rem)]" : "px-3 py-4 md:px-4 lg:px-5 lg:py-6 2xl:px-10 2xl:py-8 compact:py-3 laptop:px-4"}`}>
            {isLoading && moduleKey !== null ? (
              <div className="flex h-64 items-center justify-center"><LoadingSpinner label="Verificando permissões..." /></div>
            ) : allowed ? (
              <>
                <SectionTabs />
                {children}
              </>
            ) : homePath && homePath !== pathname ? (
              <div className="flex h-64 items-center justify-center"><LoadingSpinner label="Abrindo sua tela..." /></div>
            ) : (
              <div className="flex h-64 flex-col items-center justify-center gap-1 text-center">
                <p className="text-base font-semibold text-[#051647] dark:text-white">Sem permissão para acessar esta tela</p>
                <p className="text-sm text-slate-500 dark:text-slate-400">Peça a um administrador para liberar o acesso ao seu cargo.</p>
              </div>
            )}
          </div>
        </main>
      </div>
      <MobileBottomBar onMenu={openMenu} />
    </div>
  );
}
