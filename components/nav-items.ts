import {
  AlertTriangle, Award, BarChart3, CalendarClock, ScrollText, Send, Coins, FileText, Gem, KeyRound, Kanban, Layers, LayoutDashboard, Megaphone, MessageSquare, MessageSquareText,
  PackageSearch, ListOrdered, Settings, Sparkles, Store, Target, Trophy, UserCog, Users, Workflow, Zap,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { title: string; href: string; icon: LucideIcon; short?: string };

/** Itens do menu principal (sidebar no desktop, gaveta no celular). Visibilidade sempre pelo RBAC (canAccessModule). */
export const MENU_ITEMS: NavItem[] = [
  { title: "Painel", href: "/painel", icon: LayoutDashboard },
  { title: "Pipelines", href: "/", icon: Kanban },
  { title: "Contatos & Clientes", href: "/contatos", icon: Users },
  { title: "Segmentos", href: "/segmentos", icon: Layers },
  { title: "Atendimento", href: "/chat", icon: MessageSquare, short: "Atendimento" },
  { title: "Catálogo de Produtos", href: "/produtos", icon: PackageSearch },
  { title: "Filas", href: "/filas", icon: ListOrdered },
  { title: "Respostas Rápidas", href: "/respostas-rapidas", icon: MessageSquareText },
  { title: "Métricas de Atendimento", href: "/metricas-atendimento", icon: BarChart3 },
  { title: "Desempenho de Atendentes", href: "/atendentes", icon: Users, short: "Atendentes" },
  { title: "Vendas ao vivo", href: "/vendas/ao-vivo", icon: Zap, short: "Ao Vivo" },
  { title: "Lojas", href: "/lojas", icon: Store },
  { title: "Metas de vendedores", href: "/vendas/metas", icon: Target, short: "Metas" },
  { title: "Campanhas e premiações", href: "/vendas/campanhas", icon: Trophy },
  { title: "Brasil Points", href: "/brasil-points", icon: Coins },
  { title: "Campanhas e disparos", href: "/campanhas", icon: Megaphone },
  { title: "Modelos WhatsApp", href: "/modelos", icon: FileText },
  { title: "Pesquisas NPS", href: "/nps", icon: Award },
  { title: "Automações", href: "/automacoes", icon: Workflow },
  { title: "Clientes VIP & Pontuação", href: "/clientes-vip", icon: Gem },
  { title: "Usuários", href: "/usuarios", icon: UserCog },
  { title: "Permissões", href: "/permissoes", icon: KeyRound },
  { title: "Régua de Cobrança", href: "/financeiro/regua", icon: CalendarClock, short: "Régua" },
  { title: "Campanhas de Cobrança", href: "/financeiro/campanhas", icon: Send, short: "Cobrança" },
  { title: "Inadimplentes", href: "/financeiro/inadimplentes", icon: AlertTriangle },
  { title: "Logs de Cobrança", href: "/financeiro/logs", icon: ScrollText, short: "Logs" },
  { title: "Inteligência Artificial", href: "/ia", icon: Sparkles },
  { title: "Configurações", href: "/configuracoes", icon: Settings },
];

/** Atalhos da barra inferior no celular (os mais usados em movimento), na ordem; o 4º botão é sempre "Menu". */
export const BOTTOM_SHORTCUTS = ["/vendas/ao-vivo", "/chat", "/atendentes", "/vendas/metas", "/painel", "/"];

const EXTRA_TITLES: Record<string, string> = { "/manual": "Manual do sistema", "/perfil": "Meu perfil", "/cargos": "Cargos" };

/** Título da página atual para o cabeçalho do celular (rota exata ou o item de menu mais específico). */
export function pageTitle(pathname: string) {
  if (EXTRA_TITLES[pathname]) return EXTRA_TITLES[pathname];
  const match = MENU_ITEMS.filter((item) => item.href === pathname || (item.href !== "/" && pathname.startsWith(`${item.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return match?.title ?? "Óticas Brasil";
}

export const navByHref = (href: string) => MENU_ITEMS.find((item) => item.href === href);
