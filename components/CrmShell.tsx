"use client";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronRight, ShieldOff } from "lucide-react";
import { Sidebar } from "@/components/Sidebar";
import { TabSystem } from "@/components/TabSystem";
import { ThemeSwitch } from "@/components/ThemeSwitch";
import { Traco } from "@/components/kit/carregamentos";
import { BarraRotaNavegacao } from "@/components/kit/BarraRotaNavegacao";
import { usePermissions } from "@/hooks/usePermissions";
import { useCrmTheme } from "@/hooks/useCrmTheme";
import { moduleForPath } from "@/lib/permissions";

export function CrmShell({ children }: { children: React.ReactNode }) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const pathname = usePathname();
  const { isLoading, modules } = usePermissions();
  const { isDark, toggleTheme } = useCrmTheme();
  const moduleKey = moduleForPath(pathname);
  // Enquanto modules estiver null (carregando ou falha), não bloquear — tratar como loading
  const allowed = moduleKey === null || modules === null || modules[moduleKey] === true;
  const isChat = pathname === "/chat";

  return (
    <div className="h-dvh">
      <div className="mx-auto flex h-dvh max-w-[1920px] items-start gap-4 overflow-hidden px-0 py-4 sm:px-4 lg:pl-5 lg:pr-5">
        <div className="relative hidden lg:block">
          <Sidebar collapsed={sidebarCollapsed} />
          <button
            type="button"
            onClick={() => setSidebarCollapsed((v) => !v)}
            aria-label={sidebarCollapsed ? "Expandir menu" : "Recolher menu"}
            title={sidebarCollapsed ? "Expandir menu" : "Recolher menu"}
            className="absolute -right-3 top-[38px] z-50 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full border border-av-line-strong bg-av-surface text-av-muted shadow-[var(--av-shadow)] transition-colors hover:text-av-ink cursor-pointer"
          >
            <ChevronRight className={`h-3.5 w-3.5 transition-transform duration-200 ${sidebarCollapsed ? "" : "rotate-180"}`} />
          </button>
        </div>

        <main className={`relative flex h-full min-w-0 flex-1 flex-col overflow-hidden rounded-[20px] border border-av-line bg-av-canvas/60 shadow-[var(--av-shadow)]`}>
          <BarraRotaNavegacao className="!absolute inset-x-0 top-0 z-30 !bg-transparent" />
          {/* Topbar: abas abertas + tema, com o vidro fosco do kit */}
          <div className="z-20 flex h-[60px] shrink-0 items-end gap-3 border-b border-av-line bg-[color-mix(in_srgb,var(--av-surface)_70%,transparent)] px-3 backdrop-blur-[12px] sm:px-5">
            <TabSystem />
            <div className="mb-[13px] flex shrink-0 items-center gap-2">
              <ThemeSwitch isDark={isDark} onToggle={toggleTheme} />
            </div>
          </div>
          <div className={`min-h-0 flex-1 ${isChat ? "overflow-hidden" : "overflow-y-auto"}`}>
            <div className={`mx-auto w-full max-w-[1680px] ${isChat ? "h-full overflow-hidden p-0" : "px-4 py-6 sm:px-6 sm:py-7 xl:px-8"}`}>
              {isLoading && moduleKey !== null ? (
                <div className="grid h-64 place-items-center" role="status" aria-label="Verificando permissões">
                  <div className="grid justify-items-center gap-3">
                    <Traco />
                    <span className="av-eyebrow !text-av-muted">Verificando acesso</span>
                  </div>
                </div>
              ) : allowed ? (
                children
              ) : (
                <div className="grid h-72 place-items-center">
                  <div className="grid justify-items-center gap-2.5 text-center">
                    <span className="grid h-16 w-16 place-items-center rounded-[18px] bg-av-acento-ghost text-av-acento">
                      <ShieldOff className="h-7 w-7" />
                    </span>
                    <p className="text-[15px] font-semibold text-av-ink">Sem permissão para acessar esta tela</p>
                    <p className="max-w-[36ch] text-[13px] text-av-faint">Peça a um administrador para liberar o acesso ao seu cargo.</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
