import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { AUDIT_FALLBACK, auditArea, auditDefaultAction, isAuditedRequest } from "@/lib/audit-log";

/** Rotas com POST/PUT/PATCH/DELETE em app/api, com [param] trocado por um valor de exemplo. */
function mutatingRoutes(dir = "app/api"): { method: string; path: string }[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return mutatingRoutes(full);
    if (name !== "route.ts") return [];
    const methods = [...readFileSync(full, "utf8").matchAll(/export (?:async function|const) (POST|PUT|PATCH|DELETE)\b/g)].map((match) => match[1]);
    const path = `/${dir.replace(/\[\.\.\.[^\]]+\]/g, "x").replace(/\[[^\]]+\]/g, "abc123")}`;
    return methods.map((method) => ({ method, path }));
  });
}

describe("log de atividades", () => {
  it("registra só ações que alteram dados, sem as chamadas automáticas da tela", () => {
    expect(isAuditedRequest("PUT", "/api/automations/abc")).toBe(true);
    expect(isAuditedRequest("GET", "/api/automations/abc")).toBe(false);
    expect(isAuditedRequest("POST", "/api/chat/typing")).toBe(false);
    expect(isAuditedRequest("POST", "/api/chat/conversations/x/read")).toBe(false);
    expect(isAuditedRequest("POST", "/api/me/presence")).toBe(false);
  });

  it("texto exato da ação, sem 'criou ou executou'", () => {
    expect(auditDefaultAction("POST", "/api/chat/conversations/x/close")).toBe("Encerrou uma conversa");
    expect(auditDefaultAction("PUT", "/api/automations/abc")).toBe("Editou uma automação");
    expect(auditDefaultAction("POST", "/api/automations")).toBe("Criou uma automação");
    expect(auditArea("/api/chat/queues/1")).toBe("Filas");
  });

  it("toda rota que altera dados (de usuário logado) tem texto próprio no log", () => {
    const missing = mutatingRoutes()
      .filter(({ method, path }) => isAuditedRequest(method, path))
      .filter(({ method, path }) => !/^\/api\/(webhook|webhooks|whatsapp\/webhook|automations\/webhook|email\/unsubscribe|integrations\/ecommerce\/(events|admin-auth)|contacts\/sync|stores\/sync|vendas\/metas\/sync)(\/|$)/.test(path) || method === "")
      .filter(({ method, path }) => auditDefaultAction(method, path).startsWith(`${AUDIT_FALLBACK[method]} em`))
      .map(({ method, path }) => `${method} ${path}`);
    expect(missing).toEqual([]);
  });
});
