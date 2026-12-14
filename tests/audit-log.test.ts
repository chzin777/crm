import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { auditArea, auditDefaultAction, isAuditedRequest } from "@/lib/audit-log";

describe("log de atividades", () => {
  it("registra só ações que alteram dados, sem as chamadas automáticas da tela", () => {
    expect(isAuditedRequest("PUT", "/api/automations/abc")).toBe(true);
    expect(isAuditedRequest("GET", "/api/automations/abc")).toBe(false);
    expect(isAuditedRequest("POST", "/api/chat/typing")).toBe(false);
    expect(isAuditedRequest("POST", "/api/chat/conversations/x/read")).toBe(false);
    expect(isAuditedRequest("POST", "/api/me/presence")).toBe(false);
  });
  it("texto da ação em português", () => {
    expect(auditDefaultAction("POST", "/api/chat/conversations/x/close")).toBe("Encerrou uma conversa");
    expect(auditDefaultAction("PUT", "/api/automations/abc")).toBe("Alterou em Automações");
    expect(auditArea("/api/chat/queues/1")).toBe("Filas");
  });
});
