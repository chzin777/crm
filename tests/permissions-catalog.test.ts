import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { state } = vi.hoisted(() => ({ state: { role: "user", permissions: {} as Record<string, unknown>, session: true } }));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: async () => (state.session ? { user: { id: "u1", name: "U", email: "u@x" } } : null) } } }));
vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: async () => ({ role: state.role, banned: false, roleRef: { permissions: state.permissions } }) } },
}));

import {
  ACTION_PERMISSIONS, APP_VIEW_CAPABILITIES, CHAT_CAPABILITIES, LEGACY_PERMISSION_KEYS, MODULES, PERMISSION_KEYS, SCOPE_VIEWS,
  canAccessModule, normalizePermissions, resolveAccess, resolvePermissions,
} from "@/lib/permissions";
import { requireModule, requirePermission } from "@/lib/api-auth";
import { presenceSettingsChanged } from "@/lib/api-policy";

const read = (path: string) => readFileSync(path, "utf8");

describe("catálogo de permissões", () => {
  it("sem chaves duplicadas e com nomenclatura padrão (módulo simples, ação recurso.acao)", () => {
    expect(new Set(PERMISSION_KEYS).size).toBe(PERMISSION_KEYS.length);
    for (const module of MODULES) expect(module.key).toMatch(/^[a-z_]+$/);
    for (const item of [...CHAT_CAPABILITIES, ...ACTION_PERMISSIONS, ...APP_VIEW_CAPABILITIES]) expect(item.key).toMatch(/^[a-z_]+\.[a-zA-Z]+$/);
    // Uma tela, uma chave: nenhum par de módulos aponta para o mesmo endereço.
    const hrefs = MODULES.map((module) => module.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    // Toda ação pertence a um módulo existente; rótulos sem repetição.
    for (const action of ACTION_PERMISSIONS) expect(MODULES.some((module) => module.key === action.module)).toBe(true);
    const labels = [...MODULES, ...CHAT_CAPABILITIES, ...ACTION_PERMISSIONS, ...APP_VIEW_CAPABILITIES].map((item) => item.label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("chaves antigas saem do catálogo e migram para a atual", () => {
    expect(PERMISSION_KEYS).not.toContain("disparos");
    expect(PERMISSION_KEYS).not.toContain("cargos");
    expect(LEGACY_PERMISSION_KEYS).toEqual({ cargos: "permissoes", disparos: "campanhas" });
    const migrated = normalizePermissions({ cargos: true, disparos: true, chave_inexistente: true });
    expect(migrated.permissoes).toBe(true);
    expect(migrated.campanhas).toBe(true);
    expect("cargos" in migrated || "disparos" in migrated || "chave_inexistente" in migrated).toBe(false);
    expect(Object.keys(migrated).sort()).toEqual([...PERMISSION_KEYS].sort());
  });

  it("ações que faltavam existem: meta do dia, auditoria, Brasil Points, presença, VMSet e reabrir", () => {
    for (const key of ["vendas.metaEditar", "atendentes.auditar", "atendentes.configurar", "brasil_points.regras", "brasil_points.lancar", "brasil_points.resgates", "presenca.configurar", "usuarios.vmset", "chat.reopen", "chat.vmset"]) {
      expect(PERMISSION_KEYS).toContain(key);
    }
  });

  it("chave nunca gravada herda o acesso de antes; gravada, vale só o marcado (sem acesso por tabela)", () => {
    expect(resolveAccess("user", { painel: true }).vendas).toBe(true);
    expect(resolveAccess("user", { painel: true, vendas: false }).vendas).toBe(false);
    expect(resolvePermissions("user", { "chat.viewAll": true })["atendentes.auditar"]).toBe(true);
    expect(resolvePermissions("user", { "chat.viewAll": true, "atendentes.auditar": false })["atendentes.auditar"]).toBe(false);
    expect(resolvePermissions("user", { "chat.close": true })["chat.reopen"]).toBe(true);
    expect(resolvePermissions("user", {})["vendas.metaEditar"]).toBe(false);
    // canAccessModule só olha a chave da tela.
    expect(canAccessModule("vendas", { painel: true })).toBe(false);
    expect(canAccessModule(null, {})).toBe(true);
  });

  it("visão por tela: padrão mantém o recorte de antes; gravada, Visão Atendente prende auditar/configurar", async () => {
    for (const view of SCOPE_VIEWS) {
      expect(view.key).toMatch(/^[a-z_]+\.visaoGeral$/);
      expect(PERMISSION_KEYS).toContain(view.key);
      expect(MODULES.some((module) => module.key === view.module)).toBe(true);
    }
    expect(resolvePermissions("user", { "chat.viewAll": true })["atendentes.visaoGeral"]).toBe(true);
    expect(resolvePermissions("user", { atendentes: true })["atendentes.visaoGeral"]).toBe(false);
    expect(resolvePermissions("user", { metricas: true })["metricas.visaoGeral"]).toBe(true);
    expect(resolvePermissions("user", { metricas: true, "metricas.visaoGeral": false })["metricas.visaoGeral"]).toBe(false);
    expect(resolvePermissions("admin", {})["atendentes.visaoGeral"]).toBe(true);

    const { attendanceAccess } = await import("@/lib/attendants/access");
    state.role = "user";
    state.permissions = { atendentes: true, "atendentes.auditar": true, "atendentes.configurar": true, "atendentes.visaoGeral": false };
    expect(await attendanceAccess("u1")).toEqual({ viewAll: false, audit: false, configure: false });
    state.permissions = { atendentes: true, "atendentes.auditar": true, "atendentes.visaoGeral": true };
    expect(await attendanceAccess("u1")).toEqual({ viewAll: true, audit: true, configure: false });
  });

  it("admin pode tudo, menos ficar restrito aos próprios clientes", () => {
    const all = resolvePermissions("admin", {});
    expect(Object.entries(all).filter(([, value]) => !value).map(([key]) => key)).toEqual(["app.somenteMeusClientes"]);
  });

  it("tempo de inatividade: só a mudança efetiva exige a ação de presença", () => {
    expect(presenceSettingsChanged({ operatorInactivitySeconds: 900 }, { operatorInactivitySeconds: 900, operatorInactivityValue: "15", operatorInactivityUnit: "minutes" })).toBe(false);
    expect(presenceSettingsChanged({}, { operatorInactivitySeconds: 900 })).toBe(false);
    expect(presenceSettingsChanged({ operatorInactivitySeconds: 900 }, { operatorInactivitySeconds: 60 })).toBe(true);
  });

  it("número completo do cliente: desligado para atendente, ligado para supervisão e admin, e o marcado no cargo vale", () => {
    expect(normalizePermissions({ chat: true, "chat.assume": true })["contatos.verTelefone"]).toBe(false);
    expect(normalizePermissions({ chat: true, "chat.viewAll": true })["contatos.verTelefone"]).toBe(true);
    expect(normalizePermissions({ chat: true, "contatos.verTelefone": true })["contatos.verTelefone"]).toBe(true);
    expect(normalizePermissions({ "chat.viewAll": true, "contatos.verTelefone": false })["contatos.verTelefone"]).toBe(false);
    expect(resolvePermissions("admin", {})["contatos.verTelefone"]).toBe(true);
  });
});

describe("guarda de permissão nas APIs", () => {
  beforeEach(() => {
    state.role = "user";
    state.permissions = {};
    state.session = true;
  });

  it("requirePermission: 401 sem sessão, 403 sem a ação, liberado com a ação ou admin", async () => {
    state.session = false;
    expect((await requirePermission("brasil_points.lancar")).response?.status).toBe(401);
    state.session = true;
    state.permissions = { brasil_points: true, "brasil_points.lancar": false };
    expect((await requirePermission("brasil_points.lancar")).response?.status).toBe(403);
    state.permissions = { "brasil_points.lancar": true };
    expect((await requirePermission("brasil_points.lancar")).user?.id).toBe("u1");
    state.role = "admin";
    state.permissions = {};
    expect((await requirePermission("vendas.metaEditar")).user?.id).toBe("u1");
  });

  it("requireModule: tela desmarcada bloqueia mesmo com módulo que antes liberava por tabela", async () => {
    state.permissions = { painel: true, vendas: false };
    expect((await requireModule("vendas")).response?.status).toBe(403);
    state.permissions = { vendas: true };
    expect((await requireModule("vendas")).user?.id).toBe("u1");
  });

  it("rotas que alteram dados checam a ação do catálogo (não só o módulo)", () => {
    expect(read("app/api/vendas/ao-vivo/meta/route.ts")).toContain('requirePermission("vendas.metaEditar")');
    expect(read("lib/brasil-points/api.ts")).toMatch(/requirePermission\("brasil_points\.regras"\)[\s\S]*requirePermission\("brasil_points\.lancar"\)[\s\S]*requirePermission\("brasil_points\.resgates"\)/);
    expect(read("app/api/brasil-points/rules/[id]/route.ts")).toContain("requirePointsRules()");
    expect(read("app/api/brasil-points/rewards/[id]/route.ts")).toContain("requirePointsRules()");
    expect(read("app/api/brasil-points/sync/route.ts")).toContain("requirePointsRules()");
    expect(read("app/api/brasil-points/ledger/route.ts")).toContain("requirePointsLaunch()");
    expect(read("app/api/brasil-points/redemptions/[id]/route.ts")).toContain("requirePointsRedemptions()");
    expect(read("app/api/atendentes/goals/route.ts")).toContain("canConfigureAttendance(");
    expect(read("app/api/atendentes/settings/route.ts")).toContain("canConfigureAttendance(");
    expect(read("app/api/atendentes/attributions/bulk-review/route.ts")).toContain("canManageAttendanceAttributions(");
    expect(read("lib/attendants/access.ts")).toContain('all["atendentes.auditar"]');
    expect(read("app/api/chat/conversations/[id]/reopen/route.ts")).toContain('requireChatActor("chat.reopen")');
    expect(read("app/api/chat/operator-copilot/route.ts")).toContain('requireChatActor("chat.vmset", ["chat"])');
    expect(read("app/api/crm/[resource]/route.ts")).toContain('access.permissions["presenca.configurar"]');
    expect(read("app/api/users/route.ts")).toContain('permissions["usuarios.vmset"]');
    expect(read("app/api/roles/route.ts")).toContain("normalizePermissions(permissions)");
  });

  it("telas com chave própria não aceitam mais módulos de outras telas no guarda", () => {
    expect(read("app/api/vendas/ao-vivo/route.ts")).toContain('requireModule("vendas")');
    expect(read("app/api/vendas/ao-vivo/stream/route.ts")).toContain('requireModule("vendas")');
    expect(read("app/api/atendentes/route.ts")).not.toMatch(/requireModule\("atendentes", /);
    expect(read("app/api/ai/settings/route.ts")).not.toContain('"configuracoes"');
    expect(read("lib/brasil-points/api.ts")).toContain('requireModule("brasil_points")');
  });

  it("migração SQL guarda cópia e é aditiva (sem DROP/DELETE)", () => {
    const sql = read("prisma/permissions-consolidation.sql");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS role_permissions_backup_20261130");
    expect(sql).toContain("- 'cargos' - 'disparos'");
    expect(sql).not.toMatch(/\b(DROP|DELETE|TRUNCATE)\b/i);
  });
});

describe("layout de /permissoes", () => {
  const page = read("app/permissoes/page.tsx");

  it("cards da mesma linha com a mesma altura e rodapé alinhado na base", () => {
    expect(page).toContain('data-permission-grid className="grid grid-cols-1 items-stretch');
    expect(page).toContain('data-permission-card className="flex h-full min-w-0 flex-col');
    expect(page).toContain('<ul className="flex-1 space-y-3">');
    expect(page).toContain('className="mt-auto pt-4');
    expect(page).toContain('data-role-grid className="grid grid-cols-1 items-stretch');
    expect(page).toContain("group relative flex h-full min-w-0 flex-col");
    expect(page).toContain("line-clamp-1 min-w-0 text-base font-bold");
  });

  it("um único componente de card para telas, atendimento, ações, visões, app e loja online; tela mostra o efetivo", () => {
    expect(page.match(/<PermissionCard\b/g)?.length).toBe(6);
    expect(page).toContain("Visão Admin (vê tudo)");
    expect(page).toContain("Visão Atendente");
    expect(page).toContain("normalizePermissions(permissions)");
    expect(page).toMatch(/title="Ações nas telas"/);
  });
});

describe("tela de entrada (homePathFor)", () => {
  it("Painel para quem tem, senão Atendimento, senão a primeira tela liberada", async () => {
    const { homePathFor } = await import("@/lib/permissions");
    expect(homePathFor({ painel: true, chat: true })).toBe("/painel");
    expect(homePathFor({ painel: false, chat: true, contatos: true })).toBe("/chat");
    expect(homePathFor({ lojas: true })).toBe("/lojas");
    expect(homePathFor({})).toBeNull();
    expect(homePathFor(null)).toBeNull();
  });
});
