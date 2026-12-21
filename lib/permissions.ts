/**
 * Catálogo único de permissões do CRM (tela /permissoes, guardas das APIs e menus).
 * - Módulos (telas): chave simples (`chat`, `vendas`...).
 * - Ações: `recurso.acao` (`chat.assume`, `vendas.metaEditar`...).
 * Testado em tests/permissions-catalog.test.ts.
 */
export const MODULES = [
  { key: "painel", label: "Painel", href: "/painel", group: "Geral" },
  // Raio X da empresa (faturamento, estoque, remanejamento): números sensíveis, só para quem for liberado.
  { key: "inteligencia", label: "Inteligência comercial", href: "/inteligencia", group: "Geral" },
  { key: "pipelines", label: "Pipelines", href: "/", group: "Vendas" },
  { key: "contatos", label: "Contatos & Clientes", href: "/contatos", group: "Vendas" },
  { key: "segmentos", label: "Segmentos", href: "/segmentos", group: "Vendas" },
  { key: "produtos", label: "Catálogo de Produtos", href: "/produtos", group: "Vendas" },
  { key: "vendas", label: "Vendas ao vivo", href: "/vendas/ao-vivo", group: "Marketing" },
  // "Disparos pelo pipeline" era a mesma tela /campanhas: consolidado em Campanhas (chave antiga migrada).
  { key: "campanhas", label: "Campanhas e disparos", href: "/campanhas", group: "Marketing" },
  { key: "aniversariantes", label: "Aniversariantes", href: "/aniversariantes", group: "Marketing" },
  { key: "modelos", label: "Modelos WhatsApp", href: "/modelos", group: "Marketing" },
  { key: "nps", label: "Pesquisas NPS", href: "/nps", group: "Marketing" },
  { key: "automacoes", label: "Automações", href: "/automacoes", group: "Marketing" },
  { key: "pontuacao", label: "Clientes VIP & Pontuação", href: "/clientes-vip", group: "Marketing" },
  { key: "indicacoes", label: "Indicação Premiada", href: "/indicacoes", group: "Marketing" },
  { key: "lojas", label: "Lojas", href: "/lojas", group: "Gestão" },
  { key: "metas", label: "Metas de vendedores", href: "/vendas/metas", group: "Gestão" },
  { key: "premiacoes", label: "Campanhas e premiações", href: "/vendas/campanhas", group: "Gestão" },
  { key: "brasil_points", label: "Brasil Points", href: "/brasil-points", group: "Gestão" },
  { key: "usuarios", label: "Usuários", href: "/usuarios", group: "Gestão" },
  { key: "permissoes", label: "Permissões", href: "/permissoes", group: "Gestão" },
  { key: "logs", label: "Logs do sistema", href: "/logs", group: "Gestão" },
  { key: "financeiro", label: "Financeiro (cobrança)", href: "/financeiro", group: "Financeiro" },
  { key: "chat", label: "Atendimento", href: "/chat", group: "Vendas" },
  { key: "instagram", label: "Instagram", href: "/instagram", group: "Vendas" },
  { key: "filas", label: "Filas de Atendimento", href: "/filas", group: "Vendas" },
  { key: "respostas", label: "Respostas Rápidas", href: "/respostas-rapidas", group: "Vendas" },
  { key: "metricas", label: "Métricas de Atendimento", href: "/metricas-atendimento", group: "Vendas" },
  { key: "atendentes", label: "Desempenho de Atendentes", href: "/atendentes", group: "Vendas" },
  { key: "configuracoes", label: "Configurações", href: "/configuracoes", group: "Geral" },
  { key: "ia", label: "Inteligência Artificial", href: "/ia", group: "Geral" },
] as const;

export type ModuleKey = (typeof MODULES)[number]["key"];
export type ModuleAccess = Record<ModuleKey, boolean>;

export const CHAT_CAPABILITIES = [
  { key: "chat.viewAll", label: "Ver todas as conversas", description: "Supervisão de todas as filas" },
  { key: "chat.assume", label: "Assumir e responder", description: "Assumir conversas e escrever ao cliente" },
  { key: "chat.transfer", label: "Transferir", description: "Passar conversas para outra fila ou pessoa" },
  { key: "chat.close", label: "Encerrar", description: "Finalizar o atendimento" },
  { key: "chat.reopen", label: "Reabrir", description: "Reabrir conversa finalizada" },
  { key: "chat.vmset", label: "Consultar VMSet", description: "Copiloto VMSet: estoque, produtos e clientes" },
  { key: "chat.queues", label: "Gerenciar filas", description: "Filas, equipe, menu e respostas prontas" },
] as const;

export type ChatCapability = (typeof CHAT_CAPABILITIES)[number]["key"];
export type ChatCapabilities = Record<ChatCapability, boolean>;

/** Ações por tela (o módulo abre a tela; a ação libera o que altera dados). */
export const ACTION_PERMISSIONS = [
  { key: "vendas.metaEditar", module: "vendas", label: "Definir a Meta do Dia", description: "Altera a meta do /vendas/ao-vivo (ver é do módulo)" },
  { key: "metas.geral", module: "metas", label: "Definir Meta Geral da rede", description: "Criar, editar e excluir a meta consolidada da empresa (dia, mês ou período)" },
  { key: "atendentes.auditar", module: "atendentes", label: "Auditar atendimentos", description: "Ver a equipe toda e aprovar/reprovar (individual e em massa)" },
  { key: "atendentes.configurar", module: "atendentes", label: "Configurar metas e regras", description: "Metas e regras de atribuição dos atendentes" },
  { key: "brasil_points.regras", module: "brasil_points", label: "Gerenciar regras e prêmios", description: "Regras de pontos, catálogo de prêmios e recálculo" },
  { key: "brasil_points.lancar", module: "brasil_points", label: "Lançar pontos manualmente", description: "Crédito ou débito manual no extrato" },
  { key: "brasil_points.resgates", module: "brasil_points", label: "Aprovar/recusar resgates", description: "Decide os pedidos de resgate de prêmios" },
  { key: "indicacoes.regras", module: "indicacoes", label: "Gerenciar regras de indicação", description: "Criar, editar e desligar campanhas/regras e prêmios da Indicação Premiada" },
  { key: "indicacoes.resgates", module: "indicacoes", label: "Dar baixa em prêmios de indicação", description: "Registrar a entrega/uso do prêmio, liberar ou cancelar indicações" },
  { key: "presenca.configurar", module: "configuracoes", label: "Configurar presença", description: "Tempo de inatividade até ficar Offline" },
  { key: "contatos.verTelefone", module: "contatos", label: "Ver número completo do cliente", description: "Sem ela o telefone do cliente aparece só com os 4 últimos dígitos (ex.: ****-8989) no atendimento, contatos e demais telas" },
  { key: "usuarios.vmset", module: "usuarios", label: "Vínculos do VMSet", description: "Lojas e CPF (vendedor VMSet) vinculados ao usuário" },
  { key: "financeiro.regua", module: "financeiro", label: "Configurar régua de cobrança", description: "Modelos, atraso mínimo e intervalo da 1ª e 2ª chamada" },
  { key: "financeiro.disparar", module: "financeiro", label: "Disparar cobrança", description: "Criar, pausar e cancelar campanhas de cobrança no WhatsApp" },
] as const;

export type ActionPermission = (typeof ACTION_PERMISSIONS)[number]["key"];

/** Visão do app de celular (definida aqui para o catálogo ficar num só lugar; lib/app-view reexporta). */
export const APP_VIEW_CAPABILITIES = [
  { key: "app.visaoGeral", label: "Visão geral no app", description: "Vendas e metas de todas as lojas (como administrador)" },
  { key: "app.visaoGerente", label: "Visão de gerente no app", description: "Vendas, vendedores e metas das lojas do usuário; lança metas" },
  { key: "app.somenteMeusClientes", label: "Só os próprios clientes", description: "Funil e contatos (app e site) mostram só quem comprou com ele no VMSet ou foi atendido por ele" },
] as const;

/**
 * Painel administrativo da loja online (oticasbrasil.com.br/admin): entra com o mesmo login do CRM e
 * cada chave libera uma área do painel. Sem nenhuma marcada, o usuário não entra no painel da loja.
 * `ecommerce` = nome da permissão no painel da loja (server/admin.js do e-commerce).
 */
export const ECOMMERCE_PERMISSIONS = [
  { key: "loja.pedidos", ecommerce: "orders", label: "Pedidos e conferência", description: "Ver e atualizar pedidos, conferir, etiquetas e trocas" },
  { key: "loja.clientes", ecommerce: "customers", label: "Clientes da loja", description: "Contas, compras e bloqueios dos clientes do site" },
  { key: "loja.catalogo", ecommerce: "catalog", label: "Catálogo e marketing", description: "Produtos, vitrines, cupons, frete grátis, ofertas e kits" },
  { key: "loja.integracao", ecommerce: "integration", label: "Ver integração VM7", description: "Conexão, pedidos enviados ao VM7, falhas e registros, sem alterar nada" },
  { key: "loja.integracaoEnviar", ecommerce: "integration_send", label: "Enviar pedidos ao VM7", description: "Enviar ou reenviar ao VM7 um pedido pago da loja online" },
  { key: "loja.configuracoes", ecommerce: "settings", label: "Configurações da loja", description: "Pagamento, entrega, dados da loja e tema" },
  { key: "loja.equipe", ecommerce: "team", label: "Equipe do painel", description: "Usuários e cargos próprios do painel da loja" },
  { key: "loja.atividades", ecommerce: "audit", label: "Atividades do painel", description: "Histórico de ações feitas no painel da loja" },
] as const;

/**
 * Visão por tela (recorte gerencial x operacional): ligada = Visão Admin (vê tudo); desligada = Visão Atendente
 * (só o próprio recorte). Vale também nas APIs: a consulta é presa ao usuário, não só a interface.
 */
export const SCOPE_VIEWS = [
  {
    key: "atendentes.visaoGeral", module: "atendentes", label: "Visão de Desempenho de Atendentes",
    admin: "Equipe toda: comparativo, filtro por atendente, metas e auditoria",
    attendant: "Só o próprio desempenho, meta e atendimentos (auditar e configurar ficam sem efeito)",
  },
  {
    key: "metricas.visaoGeral", module: "metricas", label: "Visão de Métricas de Atendimento",
    admin: "Todas as filas e atendentes, ranking da equipe e conversão",
    attendant: "Só os próprios atendimentos (filtro de atendente travado nele)",
  },
] as const;

export type ScopeView = (typeof SCOPE_VIEWS)[number]["key"];

export const PERMISSION_KEYS: readonly string[] = [
  ...MODULES.map((item) => item.key),
  ...CHAT_CAPABILITIES.map((item) => item.key),
  ...ACTION_PERMISSIONS.map((item) => item.key),
  ...SCOPE_VIEWS.map((item) => item.key),
  ...APP_VIEW_CAPABILITIES.map((item) => item.key),
  ...ECOMMERCE_PERMISSIONS.map((item) => item.key),
];
export type PermissionKey = ModuleKey | ChatCapability | ActionPermission | ScopeView | (typeof APP_VIEW_CAPABILITIES)[number]["key"] | (typeof ECOMMERCE_PERMISSIONS)[number]["key"];

/** Chaves antigas → atual (cargos virou /permissoes; "Disparos pelo pipeline" é a tela /campanhas). */
export const LEGACY_PERMISSION_KEYS: Record<string, PermissionKey> = { cargos: "permissoes", disparos: "campanhas" };

type Raw = Record<string, unknown>;
const on = (raw: Raw, ...keys: string[]) => keys.some((key) => raw[key] === true);

/**
 * Padrão de chave ainda não gravada no cargo: o mesmo acesso que ela já dava "por tabela" antes de existir
 * (prisma/permissions-consolidation.sql grava esses valores; depois de salvo em /permissoes vale só o marcado).
 */
const DEFAULTS: Partial<Record<PermissionKey, (raw: Raw) => boolean>> = {
  ia: (raw) => on(raw, "configuracoes"),
  // Logs do sistema: quem já gerencia permissões.
  logs: (raw) => on(raw, "permissoes"),
  respostas: (raw) => on(raw, "chat", "filas", "configuracoes"),
  produtos: (raw) => on(raw, "chat", "pipelines", "contatos"),
  vendas: (raw) => on(raw, "painel", "campanhas", "metricas"),
  metas: (raw) => on(raw, "lojas", "usuarios"),
  premiacoes: (raw) => on(raw, "metas", "lojas", "usuarios"),
  // Página de aniversariantes: quem já disparava campanhas.
  aniversariantes: (raw) => on(raw, "campanhas"),
  brasil_points: (raw) => on(raw, "metas", "usuarios"),
  atendentes: (raw) => on(raw, "metricas", "chat"),
  "chat.reopen": (raw) => on(raw, "chat.close"),
  "chat.vmset": (raw) => on(raw, "chat"),
  "vendas.metaEditar": (raw) => on(raw, "metas"),
  "metas.geral": (raw) => on(raw, "metas", "vendas.metaEditar"),
  "atendentes.auditar": (raw) => on(raw, "chat.viewAll"),
  "atendentes.configurar": (raw) => on(raw, "chat.viewAll"),
  // Visões: o mesmo recorte de antes (equipe toda para quem auditava/configurava/supervisionava; métricas sempre gerais).
  "atendentes.visaoGeral": (raw) => on(raw, "atendentes.auditar", "atendentes.configurar", "chat.viewAll"),
  "metricas.visaoGeral": (raw) => on(raw, "metricas"),
  "brasil_points.regras": (raw) => on(raw, "brasil_points", "metas", "usuarios"),
  "brasil_points.lancar": (raw) => on(raw, "brasil_points", "metas", "usuarios"),
  "brasil_points.resgates": (raw) => on(raw, "brasil_points", "metas", "usuarios"),
  // Indicação Premiada: quem já cuidava de campanhas ou da pontuação de clientes.
  indicacoes: (raw) => on(raw, "campanhas", "pontuacao"),
  "indicacoes.regras": (raw) => on(raw, "indicacoes", "campanhas", "pontuacao"),
  "indicacoes.resgates": (raw) => on(raw, "indicacoes", "campanhas", "pontuacao"),
  "presenca.configurar": (raw) => on(raw, "configuracoes"),
  "usuarios.vmset": (raw) => on(raw, "usuarios"),
  // Integração VM7 da loja online: quem já cuidava dos pedidos da loja.
  "loja.integracao": (raw) => on(raw, "loja.pedidos"),
  "loja.integracaoEnviar": (raw) => on(raw, "loja.pedidos"),
  // Instagram: responde em público pela marca; começa só com a supervisão do atendimento e o marketing.
  instagram: (raw) => on(raw, "chat.viewAll", "campanhas"),
  // Número completo do cliente: desligado para atendentes; supervisão (ver todas as conversas) segue vendo.
  "contatos.verTelefone": (raw) => on(raw, "chat.viewAll"),
};

const asObject = (value: unknown): Raw => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : {});

/** Permissões gravadas (com chaves antigas) → mapa completo do catálogo, sem chaves desconhecidas. */
export function normalizePermissions(permissions: unknown): Record<PermissionKey, boolean> {
  const raw: Raw = { ...asObject(permissions) };
  for (const [legacy, current] of Object.entries(LEGACY_PERMISSION_KEYS)) {
    if (!(legacy in raw)) continue;
    if (raw[legacy] === true || !(current in raw)) raw[current] = raw[legacy] === true || raw[current] === true;
    delete raw[legacy];
  }
  return Object.fromEntries(
    PERMISSION_KEYS.map((key) => [key, key in raw ? raw[key] === true : DEFAULTS[key as PermissionKey]?.(raw) ?? false]),
  ) as Record<PermissionKey, boolean>;
}

export const isAdminRole = (role: string | null | undefined) => (role ?? "").split(",").map((item) => item.trim()).includes("admin");

/** Cargo "Admin" em /permissoes: no /chat vê todas as filas, inclusive as regionais (ex.: Vendas Tocantins), como o administrador. */
export const isAdminCargo = (roleName: string | null | undefined) => (roleName ?? "").trim().toLowerCase() === "admin";

/** Tudo que o usuário pode (admin: tudo). */
export function resolvePermissions(role: string | null | undefined, permissions: unknown): Record<PermissionKey, boolean> {
  const normalized = normalizePermissions(permissions);
  if (!isAdminRole(role)) return normalized;
  // Admin tem tudo, menos as restrições de visão do app ("só os próprios clientes").
  return Object.fromEntries(PERMISSION_KEYS.map((key) => [key, key === "app.somenteMeusClientes" ? false : true])) as Record<PermissionKey, boolean>;
}

export function resolveAccess(role: string | null | undefined, permissions: unknown): ModuleAccess {
  const all = resolvePermissions(role, permissions);
  return Object.fromEntries(MODULES.map((module) => [module.key, all[module.key]])) as ModuleAccess;
}

export function resolveChatCapabilities(role: string | null | undefined, permissions: unknown): ChatCapabilities {
  const all = resolvePermissions(role, permissions);
  return Object.fromEntries(CHAT_CAPABILITIES.map((capability) => [capability.key, all[capability.key]])) as ChatCapabilities;
}

/** Tela liberada só pela chave dela (o que está marcado em /permissoes é o que vale). */
export function canAccessModule(key: ModuleKey | null, modules: Partial<ModuleAccess> | null | undefined): boolean {
  return key === null || modules?.[key] === true;
}

export function moduleForPath(pathname: string): ModuleKey | null {
  const match = MODULES.find((module) => (module.href === "/" ? pathname === "/" : pathname === module.href || pathname.startsWith(`${module.href}/`)));
  return match?.key ?? null;
}

/** Ordem da tela inicial: Painel para quem tem, senão Atendimento, senão a primeira tela liberada do menu. */
const HOME_PRIORITY: readonly ModuleKey[] = ["painel", "chat", "pipelines", "vendas", "contatos"];

/** Tela de entrada do usuário conforme as permissões (null quando nenhuma tela está liberada). */
export function homePathFor(modules: Partial<ModuleAccess> | null | undefined): string | null {
  if (!modules) return null;
  const key = HOME_PRIORITY.find((item) => modules[item] === true) ?? MODULES.find((module) => modules[module.key] === true)?.key;
  return key ? MODULES.find((module) => module.key === key)!.href : null;
}
