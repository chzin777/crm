import "server-only";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";

/**
 * Log de atividades (/logs): uma linha por requisição que altera dados (POST/PUT/PATCH/DELETE) de um usuário logado.
 * O middleware marca a requisição (x-audit-id/method/path); a primeira checagem de sessão grava a linha genérica
 * e a rota pode detalhar a mesma linha com auditAction ("Pausou a automação X").
 */

export const AUDIT_HEADERS = { id: "x-audit-id", method: "x-audit-method", path: "x-audit-path" } as const;

/** Chamadas automáticas da tela (presença, digitando, lida, prévias e consultas): não são ações de alguém. */
const IGNORED = [
  /^\/api\/me\/presence/, /^\/api\/me\/novidades/, /^\/api\/users\/presence\//, /^\/api\/chat\/typing/, /^\/api\/chat\/conversations\/[^/]+\/read$/,
  /^\/api\/contacts\/search/, /^\/api\/vmset\/quick-query/, /^\/api\/segments\/audience/, /^\/api\/ai\/check/, /^\/api\/ai\/playground/,
  /^\/api\/ai\/knowledge\/search/, /\/preview$/, /^\/api\/db\/refresh-materialized-view/, /^\/api\/financeiro\/clientes$/, /^\/api\/financeiro\/regua\/pipeline$/, /^\/api\/metas\/comemoracoes$/, /^\/api\/chat\/clock/, /^\/api\/auth\//, /^\/api\/audit-logs/,
  /^\/api\/instagram\/threads\/[^/]+\/read$/,
];

export const isAuditedRequest = (method: string, path: string) =>
  method !== "GET" && method !== "HEAD" && method !== "OPTIONS" && path.startsWith("/api/") && !IGNORED.some((pattern) => pattern.test(path));

const AREAS: [RegExp, string][] = [
  [/^\/api\/automations/, "Automações"], [/^\/api\/chat\/queues/, "Filas"], [/^\/api\/chat\/quick-replies/, "Respostas rápidas"],
  [/^\/api\/chat\/settings|^\/api\/chat\/menu/, "Configurações do atendimento"], [/^\/api\/chat/, "Atendimento"], [/^\/api\/whatsapp/, "WhatsApp"], [/^\/api\/instagram/, "Instagram"],
  [/^\/api\/email-marketing|^\/api\/email/, "E-mail marketing"], [/^\/api\/campaigns/, "Campanhas"], [/^\/api\/segments/, "Segmentos"],
  [/^\/api\/contacts/, "Contatos"], [/^\/api\/pipeline|^\/api\/crm/, "Pipeline"], [/^\/api\/users/, "Usuários"], [/^\/api\/roles/, "Permissões"],
  [/^\/api\/stores/, "Lojas"], [/^\/api\/metas/, "Metas"], [/^\/api\/vendas/, "Vendas"], [/^\/api\/financeiro/, "Financeiro"],
  [/^\/api\/nps/, "NPS"], [/^\/api\/ai/, "Inteligência Artificial"], [/^\/api\/brasil-points/, "Brasil Points"], [/^\/api\/indicacoes/, "Indicações"],
  [/^\/api\/produtos/, "Produtos"], [/^\/api\/scoring|^\/api\/rfvp/, "Pontuação"], [/^\/api\/upload/, "Arquivos"], [/^\/api\/manual/, "Manual"],
  [/^\/api\/unilentes/, "Unilentes"], [/^\/api\/integrations/, "Integrações"], [/^\/api\/aniversariantes/, "Aniversariantes"], [/^\/api\/me/, "Minha conta"],
];

export function auditArea(path: string) {
  return AREAS.find(([pattern]) => pattern.test(path))?.[1] ?? "Sistema";
}

/** Texto exato de cada ação (método + rota). Rota nova sem texto aqui cai no verbo do método. */
const ACTIONS: [string, RegExp, string][] = [
  ["POST", /^\/api\/ai\/knowledge$/, "Adicionou conhecimento à IA"],
  ["PATCH", /^\/api\/ai\/knowledge\/[^/]+$/, "Editou conhecimento da IA"],
  ["DELETE", /^\/api\/ai\/knowledge\/[^/]+$/, "Excluiu conhecimento da IA"],
  ["POST", /^\/api\/ai\/memory$/, "Reindexou a base de conhecimento da IA"],
  ["POST", /^\/api\/ai\/modules$/, "Criou módulo da IA"],
  ["PATCH", /^\/api\/ai\/modules\/[^/]+$/, "Editou módulo da IA"],
  ["DELETE", /^\/api\/ai\/modules\/[^/]+$/, "Excluiu módulo da IA"],
  ["POST", /^\/api\/ai\/modules\/[^/]+\/revisions$/, "Restaurou versão de módulo da IA"],
  ["POST", /^\/api\/ai\/modules\/reorder$/, "Reordenou módulos da IA"],
  ["POST", /^\/api\/ai\/rules$/, "Criou regra da IA"],
  ["PUT", /^\/api\/ai\/rules\/[^/]+$/, "Editou regra da IA"],
  ["DELETE", /^\/api\/ai\/rules\/[^/]+$/, "Excluiu regra da IA"],
  ["PUT", /^\/api\/ai\/settings$/, "Alterou configurações da IA"],
  ["POST", /^\/api\/ai\/skills$/, "Criou habilidade da IA"],
  ["PUT", /^\/api\/ai\/skills\/[^/]+$/, "Editou habilidade da IA"],
  ["DELETE", /^\/api\/ai\/skills\/[^/]+$/, "Excluiu habilidade da IA"],
  ["POST", /^\/api\/ai\/skills\/[^/]+\/revisions$/, "Restaurou versão de habilidade da IA"],
  ["POST", /^\/api\/app\/conversa\/sugestoes$/, "Pediu sugestões no app"],
  ["PUT", /^\/api\/app\/vendas$/, "Salvou vendas no app"],
  ["POST", /^\/api\/atendentes\/attributions\/bulk\-review$/, "Revisou atribuições de vendas em massa"],
  ["PUT", /^\/api\/atendentes\/goals$/, "Alterou metas de atendentes"],
  ["PATCH", /^\/api\/atendentes\/[^/]+$/, "Revisou atribuição de venda"],
  ["POST", /^\/api\/atendentes$/, "Registrou atribuição de venda"],
  ["PATCH", /^\/api\/atendentes\/settings$/, "Alterou configurações de desempenho"],
  ["POST", /^\/api\/auth\/primeiro\-acesso$/, "Definiu a senha no primeiro acesso"],
  ["PUT", /^\/api\/automations\/commercial$/, "Alterou automações comerciais"],
  ["POST", /^\/api\/automations\/generate$/, "Gerou automação com IA"],
  ["PUT", /^\/api\/automations\/[^/]+$/, "Editou uma automação"],
  ["DELETE", /^\/api\/automations\/[^/]+$/, "Excluiu uma automação"],
  ["POST", /^\/api\/automations\/[^/]+\/test$/, "Testou uma automação"],
  ["DELETE", /^\/api\/automations\/[^/]+\/webhook\-sample$/, "Limpou exemplo de webhook de automação"],
  ["POST", /^\/api\/automations$/, "Criou uma automação"],
  ["POST", /^\/api\/brasil\-points\/ledger$/, "Lançou Brasil Points"],
  ["PUT", /^\/api\/brasil\-points\/redemptions\/[^/]+$/, "Atualizou resgate de Brasil Points"],
  ["PUT", /^\/api\/brasil\-points\/rewards\/[^/]+$/, "Editou prêmio do Brasil Points"],
  ["POST", /^\/api\/brasil\-points\/rewards$/, "Criou prêmio do Brasil Points"],
  ["PUT", /^\/api\/brasil\-points\/rules\/[^/]+$/, "Editou regra do Brasil Points"],
  ["DELETE", /^\/api\/brasil\-points\/rules\/[^/]+$/, "Excluiu regra do Brasil Points"],
  ["POST", /^\/api\/brasil\-points\/rules$/, "Criou regra do Brasil Points"],
  ["POST", /^\/api\/brasil\-points\/sync$/, "Recalculou o Brasil Points agora"],
  ["POST", /^\/api\/campaigns\/dispatch$/, "Disparou uma campanha"],
  ["POST", /^\/api\/campaigns\/gerar\-ia$/, "Gerou texto de campanha com IA"],
  ["PATCH", /^\/api\/campaigns\/[^/]+$/, "Alterou uma campanha"],
  ["DELETE", /^\/api\/campaigns\/[^/]+$/, "Excluiu uma campanha"],
  ["POST", /^\/api\/campaigns\/templates$/, "Criou modelo de campanha"],
  ["POST", /^\/api\/chat\/avatar$/, "Atualizou foto do atendimento"],
  ["POST", /^\/api\/chat\/blocked$/, "Bloqueou um contato"],
  ["DELETE", /^\/api\/chat\/blocked$/, "Desbloqueou um contato"],
  ["POST", /^\/api\/chat\/conversas\/[^/]+\/sugerir\-resposta\/feedback$/, "Avaliou sugestão de resposta da IA"],
  ["POST", /^\/api\/chat\/conversas\/[^/]+\/sugerir\-resposta$/, "Pediu sugestão de resposta à IA"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/ai\-approval\/approve$/, "Aprovou resposta da IA"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/ai\-approval\/reconsult$/, "Corrigiu o CPF e reconsultou o VMSet"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/ai\-approval\/reject$/, "Rejeitou resposta da IA"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/ai\-resume$/, "Devolveu uma conversa para a IA"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/ai$/, "Usou o copiloto de IA na conversa"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/assume$/, "Assumiu uma conversa"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/close$/, "Encerrou uma conversa"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/contact$/, "Cadastrou o contato da conversa"],
  ["PATCH", /^\/api\/chat\/conversations\/[^/]+\/contact$/, "Editou o contato da conversa"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/follow\-ups$/, "Agendou retorno"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/messages$/, "Enviou mensagem no atendimento"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/padrao\-ouro$/, "Salvou conversa como padrão ouro"],
  ["DELETE", /^\/api\/chat\/conversations\/[^/]+\/padrao\-ouro$/, "Removeu conversa do padrão ouro"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/reopen$/, "Reabriu uma conversa"],
  ["PATCH", /^\/api\/chat\/conversations\/[^/]+$/, "Alterou uma conversa"],
  ["DELETE", /^\/api\/chat\/conversations\/[^/]+$/, "Excluiu uma conversa"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/scheduled$/, "Agendou mensagem"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/transfer$/, "Transferiu uma conversa"],
  ["POST", /^\/api\/chat\/conversations$/, "Iniciou uma conversa"],
  ["PATCH", /^\/api\/chat\/follow\-ups\/[^/]+$/, "Alterou um retorno agendado"],
  ["PUT", /^\/api\/chat\/hours$/, "Alterou horário de atendimento"],
  ["POST", /^\/api\/chat\/media\/[^/]+\/retry$/, "Baixou de novo uma mídia recebida"],
  ["POST", /^\/api\/chat\/media$/, "Anexou arquivo no atendimento"],
  ["POST", /^\/api\/chat\/messages\/[^/]+\/retry$/, "Reenviou mensagem"],
  ["POST", /^\/api\/chat\/operator\-copilot$/, "Consultou o copiloto do operador"],
  ["POST", /^\/api\/chat\/queues\/[^/]+\/members$/, "Adicionou pessoa à fila"],
  ["DELETE", /^\/api\/chat\/queues\/[^/]+\/members$/, "Removeu pessoa da fila"],
  ["PATCH", /^\/api\/chat\/queues\/[^/]+$/, "Editou uma fila"],
  ["POST", /^\/api\/chat\/queues$/, "Criou uma fila"],
  ["POST", /^\/api\/chat\/quick\-replies$/, "Criou resposta rápida"],
  ["PATCH", /^\/api\/chat\/quick\-replies$/, "Editou resposta rápida"],
  ["DELETE", /^\/api\/chat\/quick\-replies$/, "Excluiu resposta rápida"],
  ["POST", /^\/api\/chat\/regional\-routing$/, "Criou região de roteamento"],
  ["DELETE", /^\/api\/chat\/scheduled\/[^/]+$/, "Cancelou mensagem agendada"],
  ["PUT", /^\/api\/chat\/settings$/, "Alterou configurações do atendimento"],
  ["PATCH", /^\/api\/chat\/team$/, "Alterou a equipe do atendimento"],
  ["PATCH", /^\/api\/contacts\/fields\/[^/]+$/, "Editou campo personalizado"],
  ["DELETE", /^\/api\/contacts\/fields\/[^/]+$/, "Excluiu campo personalizado"],
  ["POST", /^\/api\/contacts\/fields$/, "Criou campo personalizado"],
  ["PUT", /^\/api\/contacts\/[^/]+\/custom$/, "Editou campos do contato"],
  ["PATCH", /^\/api\/contacts\/[^/]+\/marketing$/, "Alterou permissão de marketing do contato"],
  ["PATCH", /^\/api\/contacts\/[^/]+\/opportunity$/, "Moveu a oportunidade do contato"],
  ["POST", /^\/api\/contacts\/[^/]+\/opportunity$/, "Criou oportunidade para o contato"],
  ["PATCH", /^\/api\/contacts\/[^/]+\/prescriptions\/[^/]+$/, "Editou receita do contato"],
  ["DELETE", /^\/api\/contacts\/[^/]+\/prescriptions\/[^/]+$/, "Excluiu receita do contato"],
  ["POST", /^\/api\/contacts\/[^/]+\/prescriptions$/, "Cadastrou receita do contato"],
  ["PATCH", /^\/api\/contacts\/[^/]+$/, "Editou um contato"],
  ["POST", /^\/api\/contacts$/, "Cadastrou um contato"],
  ["POST", /^\/api\/contacts\/sync$/, "Sincronizou contatos"],
  ["PUT", /^\/api\/crm\/[^/]+$/, "Salvou dados do CRM"],
  ["POST", /^\/api\/dashboard\/conversion$/, "Reanalisou objeções das conversas"],
  ["POST", /^\/api\/dashboard\/customers\/reactivate$/, "Reativou clientes"],
  ["PATCH", /^\/api\/email\-marketing\/campaigns\/[^/]+$/, "Editou campanha de e-mail"],
  ["DELETE", /^\/api\/email\-marketing\/campaigns\/[^/]+$/, "Excluiu campanha de e-mail"],
  ["POST", /^\/api\/email\-marketing\/campaigns\/[^/]+\/send$/, "Campanha de e-mail"],
  ["POST", /^\/api\/email\-marketing\/campaigns\/[^/]+\/test$/, "Enviou teste de campanha de e-mail"],
  ["POST", /^\/api\/email\-marketing\/campaigns$/, "Criou campanha de e-mail"],
  ["POST", /^\/api\/email\-marketing\/images$/, "Enviou imagem para e-mail"],
  ["DELETE", /^\/api\/email\-marketing\/templates\/[^/]+$/, "Excluiu modelo de e-mail"],
  ["POST", /^\/api\/email\-marketing\/templates$/, "Criou modelo de e-mail"],
  ["PATCH", /^\/api\/financeiro\/campanhas\/[^/]+$/, "Alterou campanha de cobrança"],
  ["POST", /^\/api\/financeiro\/campanhas$/, "Criou campanha de cobrança"],
  ["PUT", /^\/api\/financeiro\/regua\/automatica$/, "Alterou régua automática de cobrança"],
  ["PUT", /^\/api\/financeiro\/regua\/pipeline$/, "Alterou etapas da régua de cobrança"],
  ["PUT", /^\/api\/financeiro\/regua$/, "Alterou a régua de cobrança"],
  ["DELETE", /^\/api\/financeiro\/regua$/, "Excluiu etapa da régua de cobrança"],
  ["POST", /^\/api\/instagram$/, "Conectou a conta do Instagram"],
  ["DELETE", /^\/api\/instagram$/, "Desconectou a conta do Instagram"],
  ["POST", /^\/api\/instagram\/sync$/, "Atualizou o Instagram"],
  ["POST", /^\/api\/instagram\/threads\/[^/]+$/, "Respondeu direct do Instagram"],
  ["POST", /^\/api\/instagram\/comments\/[^/]+$/, "Tratou comentário do Instagram"],
  ["PUT", /^\/api\/indicacoes\/campaigns\/[^/]+$/, "Editou campanha de indicação"],
  ["DELETE", /^\/api\/indicacoes\/campaigns\/[^/]+$/, "Excluiu campanha de indicação"],
  ["POST", /^\/api\/indicacoes\/campaigns$/, "Criou campanha de indicação"],
  ["POST", /^\/api\/indicacoes\/codes\/[^/]+\/send$/, "Enviou link de indicação ao cliente"],
  ["POST", /^\/api\/indicacoes\/codes$/, "Gerou link de indicação"],
  ["PATCH", /^\/api\/indicacoes\/referrals\/[^/]+$/, "Alterou uma indicação"],
  ["POST", /^\/api\/indicacoes\/sync$/, "Sincronizou indicações"],
  ["POST", /^\/api\/integrations\/ecommerce\/promotions$/, "Alterou promoções da loja online"],
  ["PUT", /^\/api\/inteligencia\/resumo\-whatsapp$/, "Alterou o resumo diário no WhatsApp"],
  ["POST", /^\/api\/inteligencia\/resumo\-whatsapp$/, "Resumo diário no WhatsApp"],
  ["POST", /^\/api\/inteligencia\/sincronizar$/, "Sincronizou a inteligência comercial"],
  ["POST", /^\/api\/links$/, "Criou link rastreável"],
  ["PATCH", /^\/api\/manual\/videos\/[^/]+$/, "Editou vídeo do manual"],
  ["DELETE", /^\/api\/manual\/videos\/[^/]+$/, "Excluiu vídeo do manual"],
  ["POST", /^\/api\/manual\/videos\/reorder$/, "Reordenou vídeos do manual"],
  ["POST", /^\/api\/manual\/videos$/, "Adicionou vídeo ao manual"],
  ["PUT", /^\/api\/manual\/videos\/upload$/, "Enviou vídeo do manual"],
  ["PUT", /^\/api\/metrics\/pricing$/, "Alterou preços da Meta"],
  ["POST", /^\/api\/mobile\/brasil\-points\/rewards\/[^/]+\/redeem$/, "Resgatou prêmio do Brasil Points"],
  ["PATCH", /^\/api\/notifications$/, "Marcou notificações como lidas"],
  ["POST", /^\/api\/nps$/, "Registrou resposta de NPS"],
  ["POST", /^\/api\/pipeline\/sync$/, "Sincronizou o pipeline"],
  ["POST", /^\/api\/produtos\/sync$/, "Sincronizou produtos"],
  ["PUT", /^\/api\/rfvp$/, "Alterou critérios do RFV-P"],
  ["POST", /^\/api\/rfvp$/, "Recalculou o RFV-P agora"],
  ["POST", /^\/api\/scoring\/[^/]+$/, "Ajustou pontos do contato manualmente"],
  ["PUT", /^\/api\/scoring$/, "Alterou regras de pontuação"],
  ["POST", /^\/api\/segments\/import$/, "Importou planilha de contatos"],
  ["POST", /^\/api\/stores\/geocode$/, "Atualizou localização das lojas"],
  ["POST", /^\/api\/stores$/, "Cadastrou uma loja"],
  ["PATCH", /^\/api\/stores$/, "Editou uma loja"],
  ["DELETE", /^\/api\/stores$/, "Excluiu uma loja"],
  ["POST", /^\/api\/stores\/sync$/, "Sincronizou lojas"],
  ["POST", /^\/api\/sync\/incremental$/, "Sincronizou dados do VMSet"],
  ["POST", /^\/api\/unilentes\/pedidos$/, "Enviou pedido à Unilentes"],
  ["POST", /^\/api\/upload$/, "Enviou um arquivo"],
  ["POST", /^\/api\/users$/, "Criou um usuário"],
  ["PATCH", /^\/api\/users$/, "Editou um usuário"],
  ["DELETE", /^\/api\/users$/, "Excluiu um usuário"],
  ["POST", /^\/api\/roles$/, "Criou um cargo"],
  ["PATCH", /^\/api\/roles$/, "Alterou permissões de um cargo"],
  ["DELETE", /^\/api\/roles$/, "Excluiu um cargo"],
  ["PUT", /^\/api\/vendas\/ao\-vivo\/meta$/, "Alterou a meta do dia"],
  ["PUT", /^\/api\/vendas\/campanhas\/[^/]+$/, "Editou campanha de premiação"],
  ["POST", /^\/api\/vendas\/campanhas$/, "Criou campanha de premiação"],
  ["PUT", /^\/api\/vendas\/campanhas\/vinculos$/, "Alterou vínculos de campanhas de premiação"],
  ["PUT", /^\/api\/vendas\/metas\/geral\/[^/]+$/, "Editou a meta geral"],
  ["DELETE", /^\/api\/vendas\/metas\/geral\/[^/]+$/, "Excluiu a meta geral"],
  ["POST", /^\/api\/vendas\/metas\/geral$/, "Criou a meta geral"],
  ["PUT", /^\/api\/vendas\/metas$/, "Alterou metas de vendedores"],
  ["POST", /^\/api\/vendas\/metas\/sync$/, "Sincronizou metas"],
  ["POST", /^\/api\/whatsapp\/bulk\-send\/[^/]+\/retry$/, "Reenviou falhas de envio em massa"],
  ["PATCH", /^\/api\/whatsapp\/bulk\-send\/[^/]+$/, "Alterou envio em massa"],
  ["POST", /^\/api\/whatsapp\/bulk\-send$/, "Iniciou envio em massa no WhatsApp"],
  ["POST", /^\/api\/whatsapp\/connection$/, "Conectou o WhatsApp"],
  ["DELETE", /^\/api\/whatsapp\/connection$/, "Desconectou o WhatsApp"],
  ["POST", /^\/api\/whatsapp\/send$/, "Enviou mensagem no WhatsApp"],
  ["POST", /^\/api\/whatsapp\/templates$/, "Criou modelo de WhatsApp"],
  ["PUT", /^\/api\/whatsapp\/templates$/, "Editou modelo de WhatsApp"],
  ["DELETE", /^\/api\/whatsapp\/templates$/, "Excluiu modelo de WhatsApp"],
];

export const AUDIT_FALLBACK: Record<string, string> = { POST: "Executou uma ação", PUT: "Alterou dados", PATCH: "Alterou dados", DELETE: "Excluiu dados" };

/** "Encerrou uma conversa", "Editou uma automação"... A rota pode detalhar ainda mais com auditAction. */
export const auditDefaultAction = (method: string, path: string) =>
  ACTIONS.find(([verb, pattern]) => verb === method && pattern.test(path))?.[2] ?? `${AUDIT_FALLBACK[method] ?? "Executou uma ação"} em ${auditArea(path)}`;

type AuditUser = { id: string; name?: string | null; email?: string | null };
const recorded = new Set<string>();

async function requestInfo() {
  const list = await headers().catch(() => null);
  if (!list) return null;
  const id = list.get(AUDIT_HEADERS.id);
  const method = list.get(AUDIT_HEADERS.method) ?? "";
  const path = list.get(AUDIT_HEADERS.path) ?? "";
  if (!id || !/^[a-zA-Z0-9-]{16,64}$/.test(id) || !isAuditedRequest(method, path)) return null;
  const ip = (list.get("cf-connecting-ip") ?? list.get("x-forwarded-for")?.split(",")[0] ?? "").trim().slice(0, 64) || null;
  return { id, method, path: path.slice(0, 500), ip };
}

/** Linha genérica da requisição (uma por requisição, mesmo com várias checagens de sessão). Nunca derruba a rota. */
export async function auditRequest(user: AuditUser) {
  try {
    const info = await requestInfo();
    if (!info || recorded.has(info.id)) return;
    recorded.add(info.id);
    if (recorded.size > 5000) recorded.clear();
    await prisma.auditLog.createMany({
      data: { id: info.id, userId: user.id, userName: (user.name ?? "").slice(0, 200), userEmail: (user.email ?? "").slice(0, 200), method: info.method, path: info.path, area: auditArea(info.path), action: auditDefaultAction(info.method, info.path), ip: info.ip },
      skipDuplicates: true,
    });
  } catch (error) {
    console.error("[audit] falha ao gravar:", error instanceof Error ? error.message : error);
  }
}

/** Texto exato da ação desta requisição ("Pausou a automação NPS 30 min") e detalhes (antes/depois). */
export async function auditAction(user: AuditUser, action: string, details?: Record<string, unknown>) {
  try {
    const info = await requestInfo();
    if (!info) return;
    const data = { action: action.slice(0, 500), details: (details ?? undefined) as never };
    await prisma.auditLog.upsert({
      where: { id: info.id },
      create: { id: info.id, userId: user.id, userName: (user.name ?? "").slice(0, 200), userEmail: (user.email ?? "").slice(0, 200), method: info.method, path: info.path, area: auditArea(info.path), ip: info.ip, ...data },
      update: data,
    });
  } catch (error) {
    console.error("[audit] falha ao detalhar:", error instanceof Error ? error.message : error);
  }
}
