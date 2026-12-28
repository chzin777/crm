"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { navByHref, sectionOf } from "@/components/nav-items";
import { usePermissions } from "@/hooks/usePermissions";
import { canAccessModule, moduleForPath } from "@/lib/permissions";

/** Abas entre as telas que dividem o mesmo botão do menu (ex.: Metas e Premiações). Só mostra as liberadas para o cargo. */
export function SectionTabs() {
  const pathname = usePathname();
  const { modules } = usePermissions();
  const section = sectionOf(pathname);
  const items = (section?.hrefs ?? []).filter((href) => canAccessModule(moduleForPath(href), modules)).map((href) => navByHref(href)!);
  if (!section || items.length < 2) return null;
  return (
    <nav aria-label={section.label} className="mb-5 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-[#dfe3ea] compact:mb-3">
      {items.map((item) => {
        const Icon = item.icon;
        const active = item.href === pathname;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap border-b-[3px] px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#002187] ${active ? "border-[#C4D600] text-[#051647]" : "border-transparent text-slate-500 hover:text-[#051647]"}`}
          >
            <Icon className={`h-4 w-4 ${active ? "text-[#002187]" : ""}`} />
            {item.label ?? item.title}
          </Link>
        );
      })}
    </nav>
  );
}
