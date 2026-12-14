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
  /^\/api\/me\/presence/, /^\/api\/users\/presence\//, /^\/api\/chat\/typing/, /^\/api\/chat\/conversations\/[^/]+\/read$/,
  /^\/api\/contacts\/search/, /^\/api\/vmset\/quick-query/, /^\/api\/segments\/audience/, /^\/api\/ai\/check/, /^\/api\/ai\/playground/,
  /^\/api\/ai\/knowledge\/search/, /\/preview$/, /^\/api\/db\/refresh-materialized-view/, /^\/api\/auth\//, /^\/api\/audit-logs/,
];

export const isAuditedRequest = (method: string, path: string) =>
  method !== "GET" && method !== "HEAD" && method !== "OPTIONS" && path.startsWith("/api/") && !IGNORED.some((pattern) => pattern.test(path));

const AREAS: [RegExp, string][] = [
  [/^\/api\/automations/, "Automações"], [/^\/api\/chat\/queues/, "Filas"], [/^\/api\/chat\/quick-replies/, "Respostas rápidas"],
  [/^\/api\/chat\/settings|^\/api\/chat\/menu/, "Configurações do atendimento"], [/^\/api\/chat/, "Atendimento"], [/^\/api\/whatsapp/, "WhatsApp"],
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

const VERBS: Record<string, string> = { POST: "Criou ou executou", PUT: "Alterou", PATCH: "Alterou", DELETE: "Excluiu" };

/** Ações conhecidas pelo caminho (o mais comum no dia a dia), antes do texto genérico. */
const KNOWN: [string, RegExp, string][] = [
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/close$/, "Encerrou uma conversa"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/reopen$/, "Reabriu uma conversa"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/assume$/, "Assumiu uma conversa"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/transfer$/, "Transferiu uma conversa"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/messages$/, "Enviou mensagem no atendimento"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/ai-resume$/, "Devolveu uma conversa para a IA"],
  ["POST", /^\/api\/chat\/conversations\/[^/]+\/follow-ups$/, "Agendou retorno"],
  ["DELETE", /^\/api\/chat\/conversations\/[^/]+$/, "Excluiu uma conversa"],
  ["POST", /^\/api\/campaigns\/dispatch/, "Disparou uma campanha"],
  ["POST", /^\/api\/email-marketing\/campaigns\/[^/]+\/send$/, "Enviou ou agendou campanha de e-mail"],
  ["POST", /^\/api\/segments\/import$/, "Importou planilha de contatos"],
];

/** Texto padrão: "Encerrou uma conversa" ou "Alterou em Automações". A rota pode trocar por um texto exato com auditAction. */
export const auditDefaultAction = (method: string, path: string) =>
  KNOWN.find(([verb, pattern]) => verb === method && pattern.test(path))?.[2] ?? `${VERBS[method] ?? method} em ${auditArea(path)}`;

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
