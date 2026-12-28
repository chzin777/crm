import {
  AlertTriangle, AtSign, Award, Mail, BarChart3, Cake, CalendarClock, CalendarDays, Contact, Headphones, ScrollText, Send, Coins, FileText, Gem, Gift, KeyRound, Kanban, Layers, LayoutDashboard, Megaphone,
  MessageSquare, MessageSquareText, PackageSearch, ListOrdered, Radar, Settings, ShieldCheck, Sparkles, Store, Target, TrendingUp, Trophy, UserCog, Users, Wallet, Workflow, Zap,
  type LucideIcon,
} from "lucide-react";

/** `label` = texto curto na sidebar (dentro do grupo); `title` = nome completo (cabeçalho do celular, tooltip). */
export type NavItem = { title: string; href: string; icon: LucideIcon; short?: string; label?: string };

/** Itens do menu principal (sidebar no desktop, gaveta no celular). Visibilidade sempre pelo RBAC (canAccessModule). */
export const MENU_ITEMS: NavItem[] = [
  { title: "Painel", href: "/painel", icon: LayoutDashboard },
  { title: "Inteligência comercial", href: "/inteligencia", icon: Radar, short: "Inteligência", label: "Inteligência" },
  { title: "Pipelines", href: "/", icon: Kanban, label: "Pipeline de vendas" },
  { title: "Contatos & Clientes", href: "/contatos", icon: Users },
  { title: "Aniversariantes", href: "/aniversariantes", icon: Cake },
  { title: "Segmentos", href: "/segmentos", icon: Layers },
  { title: "Atendimento", href: "/chat", icon: MessageSquare, short: "Atendimento", label: "Conversas" },
  { title: "Agenda de retornos", href: "/chat/agenda", icon: CalendarDays, short: "Agenda", label: "Agenda" },
  { title: "Catálogo de Produtos", href: "/produtos", icon: PackageSearch, label: "Catálogo" },
  { title: "Instagram", href: "/instagram", icon: AtSign },
  { title: "Filas", href: "/filas", icon: ListOrdered },
  { title: "Respostas Rápidas", href: "/respostas-rapidas", icon: MessageSquareText },
  { title: "Métricas de Atendimento", href: "/metricas-atendimento", icon: BarChart3, label: "Métricas" },
  { title: "Desempenho de Atendentes", href: "/atendentes", icon: Users, short: "Atendentes", label: "Desempenho" },
  { title: "Vendas ao vivo", href: "/vendas/ao-vivo", icon: Zap, short: "Ao Vivo" },
  { title: "Lojas", href: "/lojas", icon: Store },
  { title: "Metas de vendedores", href: "/vendas/metas", icon: Target, short: "Metas", label: "Metas" },
  { title: "Campanhas e premiações", href: "/vendas/campanhas", icon: Trophy, label: "Premiações" },
  { title: "Brasil Points", href: "/brasil-points", icon: Coins },
  { title: "Campanhas e disparos", href: "/campanhas", icon: Megaphone, label: "Campanhas" },
  { title: "E-mail marketing", href: "/campanhas/email", icon: Mail },
  { title: "Modelos WhatsApp", href: "/modelos", icon: FileText },
  { title: "Pesquisas NPS", href: "/nps", icon: Award },
  { title: "Automações", href: "/automacoes", icon: Workflow },
  { title: "Clientes VIP & Pontuação", href: "/clientes-vip", icon: Gem, label: "Clientes VIP" },
  { title: "Indicação Premiada", href: "/indicacoes", icon: Gift, label: "Indicação Premiada" },
  { title: "Usuários", href: "/usuarios", icon: UserCog },
  { title: "Permissões", href: "/permissoes", icon: KeyRound },
  { title: "Logs do sistema", href: "/logs", icon: ScrollText, short: "Logs" },
  { title: "Régua de Cobrança", href: "/financeiro/regua", icon: CalendarClock, short: "Régua", label: "Régua" },
  { title: "Campanhas de Cobrança", href: "/financeiro/campanhas", icon: Send, short: "Cobrança", label: "Campanhas" },
  { title: "Inadimplentes", href: "/financeiro/inadimplentes", icon: AlertTriangle },
  { title: "Logs de Cobrança", href: "/financeiro/logs", icon: ScrollText, short: "Logs", label: "Logs" },
  { title: "Inteligência Artificial", href: "/ia", icon: Sparkles },
  { title: "Configurações", href: "/configuracoes", icon: Settings },
];

export type NavGroup = { id: string; label: string; icon: LucideIcon; hrefs: string[] };

/**
 * Grupos da sidebar por domínio e na ordem do dia a dia: atender → vender → relacionamento → marketing → cobrança →
 * administração. Cada item do menu (fora o Painel, que fica solto no topo) pertence a exatamente um grupo.
 */
export const NAV_GROUPS: NavGroup[] = [
  { id: "atendimento", label: "Atendimento", icon: Headphones, hrefs: ["/chat", "/chat/agenda", "/instagram", "/filas", "/respostas-rapidas", "/metricas-atendimento", "/atendentes"] },
  { id: "vendas", label: "Vendas", icon: TrendingUp, hrefs: ["/", "/vendas/ao-vivo", "/produtos", "/vendas/metas", "/vendas/campanhas", "/brasil-points"] },
  { id: "clientes", label: "Clientes", icon: Contact, hrefs: ["/contatos", "/aniversariantes", "/segmentos", "/clientes-vip", "/indicacoes"] },
  { id: "marketing", label: "Marketing", icon: Megaphone, hrefs: ["/campanhas", "/campanhas/email", "/modelos", "/automacoes", "/nps"] },
  { id: "financeiro", label: "Financeiro", icon: Wallet, hrefs: ["/financeiro/regua", "/financeiro/campanhas", "/financeiro/inadimplentes", "/financeiro/logs"] },
  { id: "administracao", label: "Administração", icon: ShieldCheck, hrefs: ["/lojas", "/usuarios", "/permissoes", "/logs", "/ia", "/configuracoes"] },
];
/**
 * Telas do mesmo assunto que dividem um único botão no menu e viram abas dentro da página (SectionTabs). Cada uma
 * mantém o próprio endereço, permissão e resultado na busca.
 */
export const NAV_SECTIONS: { label: string; hrefs: string[] }[] = [
  { label: "Métricas da equipe", hrefs: ["/metricas-atendimento", "/atendentes"] },
  { label: "Metas e premiações", hrefs: ["/vendas/metas", "/vendas/campanhas"] },
  { label: "Campanhas e e-mail", hrefs: ["/campanhas", "/campanhas/email"] },
  { label: "Usuários e acessos", hrefs: ["/usuarios", "/permissoes"] },
];
export const sectionOf = (href: string | null) => NAV_SECTIONS.find((section) => href !== null && section.hrefs.includes(href));

/** Botão do menu: `hrefs` = telas que ele representa (mais de uma quando junta uma seção). */
export type MenuButton = NavItem & { hrefs: string[] };

/** Junta as telas da mesma seção num botão só. Recebe só as telas liberadas: com uma, o botão continua com o nome dela. */
export function menuButtons(items: NavItem[]): MenuButton[] {
  return items.flatMap((item) => {
    const section = sectionOf(item.href);
    const siblings = section ? items.filter((other) => section.hrefs.includes(other.href)) : [item];
    if (siblings[0].href !== item.href) return [];
    return [{ ...item, ...(siblings.length > 1 && { label: section!.label, title: section!.label }), hrefs: siblings.map((other) => other.href) }];
  });
}

/** Itens soltos no topo, fora dos grupos. */
export const TOP_ITEMS = ["/painel", "/inteligencia"];

/** Rota atual pertence ao item? Considera subrotas (/vendas/metas/123), nunca "/" como prefixo. */
export const isNavActive = (pathname: string, href: string) => pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));

/** Item de menu mais específico para a rota atual (para o estado ativo único na sidebar). */
export function activeNavHref(pathname: string) {
  return MENU_ITEMS.filter((item) => isNavActive(pathname, item.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href ?? null;
}

/** Atalhos da barra inferior no celular (os mais usados em movimento), na ordem; o 4º botão é sempre "Menu". */
export const BOTTOM_SHORTCUTS = ["/vendas/ao-vivo", "/chat", "/atendentes", "/vendas/metas", "/painel", "/"];

const EXTRA_TITLES: Record<string, string> = { "/manual": "Manual do sistema", "/perfil": "Meu perfil", "/cargos": "Cargos" };

/** Título da página atual para o cabeçalho do celular (rota exata ou o item de menu mais específico). */
export function pageTitle(pathname: string) {
  if (EXTRA_TITLES[pathname]) return EXTRA_TITLES[pathname];
  const href = activeNavHref(pathname);
  return MENU_ITEMS.find((item) => item.href === href)?.title ?? "Óticas Brasil";
}

export const navByHref = (href: string) => MENU_ITEMS.find((item) => item.href === href);

const normalizeText = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Busca rápida do menu: todas as palavras digitadas, sem diferenciar acento; quem começa com o texto vem primeiro. */
export function searchNav<T extends NavItem>(items: T[], query: string): T[] {
  const words = normalizeText(query).split(/\s+/).filter(Boolean);
  if (!words.length) return items;
  const score = (item: T) => {
    const names = [item.label ?? "", item.title, item.short ?? ""].map(normalizeText);
    const group = normalizeText(NAV_GROUPS.find((entry) => entry.hrefs.includes(item.href))?.label ?? "");
    if (!words.every((word) => names.some((name) => name.includes(word)) || group.includes(word))) return -1;
    if (names.some((name) => name.startsWith(words.join(" ")))) return 3;
    return words.every((word) => names.some((name) => name.split(" ").some((part) => part.startsWith(word)))) ? 2 : names.some((name) => name.includes(words[0])) ? 1 : 0;
  };
  return items.map((item) => ({ item, rank: score(item) })).filter((entry) => entry.rank >= 0).sort((a, b) => b.rank - a.rank).map((entry) => entry.item);
}
