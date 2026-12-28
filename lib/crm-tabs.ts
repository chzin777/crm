import { MENU_ITEMS, activeNavHref, sectionOf } from "@/components/nav-items";

/** Abas do topo (desktop). O endereço da tela é o identificador: toda tela do menu ganha aba, sem lista paralela. */
export const EXTRA_TABS: Record<string, string> = { "/manual": "Manual", "/perfil": "Meu perfil" };
const DEFAULT_TAB = "/painel";

/** Tela (do menu ou avulsa) a que a rota pertence; null em rota sem aba. */
export function tabForPath(pathname: string): string | null {
  return Object.keys(EXTRA_TABS).find((href) => pathname === href || pathname.startsWith(`${href}/`)) ?? activeNavHref(pathname);
}

/** Abas guardadas no navegador; ignora o que não existe mais. */
export function parseTabs(raw: string | null): string[] {
  try {
    const open = (JSON.parse(raw ?? "null") as { open?: unknown } | null)?.open;
    if (!Array.isArray(open)) return [DEFAULT_TAB];
    const known = new Set([...MENU_ITEMS.map((item) => item.href), ...Object.keys(EXTRA_TABS)]);
    return [...new Set(open.filter((href): href is string => typeof href === "string" && known.has(href)))];
  } catch {
    return [DEFAULT_TAB];
  }
}

/** Abre a aba da tela atual. Tela da mesma seção (ex.: Metas e Premiações) troca de lugar com a irmã, sem abrir outra. */
export function openTab(open: string[], active: string | null): string[] {
  if (!active || open.includes(active)) return open;
  const section = sectionOf(active);
  const sibling = open.findIndex((href) => section?.hrefs.includes(href));
  return sibling < 0 ? [...open, active] : open.map((href, index) => (index === sibling ? active : href));
}

/** Fecha uma aba. `next` = tela a abrir quando a aba fechada era a atual (a vizinha da esquerda, ou a seguinte). */
export function closeTab(open: string[], active: string | null, href: string): { open: string[]; next: string | null } {
  const index = open.indexOf(href);
  const rest = open.filter((item) => item !== href);
  return { open: rest, next: href === active ? rest[Math.max(index - 1, 0)] ?? null : null };
}
