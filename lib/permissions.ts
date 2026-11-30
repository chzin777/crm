export const MODULES = [
  { key: "painel", label: "Painel", href: "/painel", group: "Geral" },
  { key: "pipelines", label: "Pipelines", href: "/", group: "Vendas" },
  { key: "contatos", label: "Contatos & Clientes", href: "/contatos", group: "Vendas" },
  { key: "segmentos", label: "Segmentos", href: "/segmentos", group: "Vendas" },
  { key: "produtos", label: "Catálogo de Produtos", href: "/produtos", group: "Vendas" },
  { key: "vendas", label: "Vendas ao vivo", href: "/vendas/ao-vivo", group: "Marketing" },
  { key: "campanhas", label: "Campanhas", href: "/campanhas", group: "Marketing" },
  { key: "disparos", label: "Disparos pelo pipeline", href: "/campanhas", group: "Marketing" },
  { key: "modelos", label: "Modelos WhatsApp", href: "/modelos", group: "Marketing" },
  { key: "nps", label: "Pesquisas NPS", href: "/nps", group: "Marketing" },
  { key: "automacoes", label: "Automações", href: "/automacoes", group: "Marketing" },
  { key: "pontuacao", label: "Clientes VIP & Pontuação", href: "/clientes-vip", group: "Marketing" },
  { key: "lojas", label: "Lojas", href: "/lojas", group: "Gestão" },
  { key: "metas", label: "Metas de vendedores", href: "/vendas/metas", group: "Gestão" },
  { key: "premiacoes", label: "Campanhas e premiações", href: "/vendas/campanhas", group: "Gestão" },
  { key: "brasil_points", label: "Brasil Points", href: "/brasil-points", group: "Gestão" },
  { key: "usuarios", label: "Usuários", href: "/usuarios", group: "Gestão" },
  { key: "permissoes", label: "Permissões", href: "/permissoes", group: "Gestão" },
  { key: "chat", label: "Atendimento", href: "/chat", group: "Vendas" },
  { key: "filas", label: "Filas de Atendimento", href: "/filas", group: "Vendas" },
  { key: "respostas", label: "Respostas Rápidas", href: "/respostas-rapidas", group: "Vendas" },
  { key: "metricas", label: "Métricas de Atendimento", href: "/metricas-atendimento", group: "Vendas" },
  { key: "atendentes", label: "Desempenho de Atendentes", href: "/atendentes", group: "Vendas" },
  { key: "configuracoes", label: "Configurações", href: "/configuracoes", group: "Geral" },
  { key: "ia", label: "Inteligência Artificial", href: "/ia", group: "Geral" },
] as const;

export type ModuleKey = (typeof MODULES)[number]["key"];
export type ModuleAccess = Record<ModuleKey, boolean>;

export const isAdminRole = (role: string | null | undefined) => (role ?? "").split(",").map((item) => item.trim()).includes("admin");

export function resolveAccess(role: string | null | undefined, permissions: unknown): ModuleAccess {
  const stored = typeof permissions === "object" && permissions !== null && !Array.isArray(permissions) ? (permissions as Record<string, unknown>) : {};
  const admin = isAdminRole(role);
  return Object.fromEntries(MODULES.map((module) => [module.key, admin || stored[module.key] === true])) as ModuleAccess;
}

export const CHAT_CAPABILITIES = [
  { key: "chat.viewAll", label: "Ver todas as conversas", description: "Supervisão de todas as filas" },
  { key: "chat.assume", label: "Assumir e responder", description: "Assumir conversas e escrever ao cliente" },
  { key: "chat.transfer", label: "Transferir", description: "Passar conversas para outra fila ou pessoa" },
  { key: "chat.close", label: "Encerrar", description: "Encerrar e reabrir conversas" },
  { key: "chat.queues", label: "Gerenciar filas", description: "Filas, equipe, menu e respostas prontas" },
] as const;

export type ChatCapability = (typeof CHAT_CAPABILITIES)[number]["key"];
export type ChatCapabilities = Record<ChatCapability, boolean>;

export function resolveChatCapabilities(role: string | null | undefined, permissions: unknown): ChatCapabilities {
  const stored = typeof permissions === "object" && permissions !== null && !Array.isArray(permissions) ? (permissions as Record<string, unknown>) : {};
  const admin = isAdminRole(role);
  return Object.fromEntries(CHAT_CAPABILITIES.map((capability) => [capability.key, admin || stored[capability.key] === true])) as ChatCapabilities;
}

/** /campanhas é a tela única de disparos: quem tem campanhas ou disparos pelo pipeline abre a tela. */
export function canAccessModule(key: ModuleKey | null, modules: Partial<ModuleAccess> | null | undefined): boolean {
  if (key === null) return true;
  if (modules?.[key] === true) return true;
  // A IA saiu de Configurações para /ia: quem já administrava Configurações continua com acesso.
  if (key === "ia") return modules?.configuracoes === true;
  // Catálogo é ferramenta de balcão: quem atende ou vende já consulta produtos.
  // Respostas rápidas acompanham o atendimento: quem atende ou gerencia filas já administra as suas.
  if (key === "respostas") return modules?.chat === true || modules?.filas === true || modules?.configuracoes === true;
  if (key === "produtos") return modules?.chat === true || modules?.pipelines === true || modules?.contatos === true;
  // Vendas ao vivo (Black Friday): gestão e marketing acompanham pelo celular sem precisar de liberação nova.
  if (key === "vendas") return modules?.painel === true || modules?.campanhas === true || modules?.metricas === true;
  // Metas de vendedores: quem já administra lojas ou usuários lança as metas sem liberação nova.
  if (key === "metas") return modules?.lojas === true || modules?.usuarios === true;
  // Campanhas com premiação: mesma gestão das metas.
  if (key === "premiacoes") return modules?.metas === true || modules?.lojas === true || modules?.usuarios === true;
  // Brasil Points: mesma gestão das metas de vendedores.
  if (key === "brasil_points") return modules?.metas === true || modules?.usuarios === true;
  // Desempenho de atendentes: gestão (métricas) audita a equipe; quem atende vê só o próprio (isolado no servidor).
  if (key === "atendentes") return modules?.metricas === true || modules?.chat === true;
  return key === "campanhas" && modules?.disparos === true;
}

export function moduleForPath(pathname: string): ModuleKey | null {
  const match = MODULES.find((module) => (module.href === "/" ? pathname === "/" : pathname === module.href || pathname.startsWith(`${module.href}/`)));
  return match?.key ?? null;
}
