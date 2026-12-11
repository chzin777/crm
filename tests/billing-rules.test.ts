import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MAX_CALLS, checkBillingPhone, fillTemplate, groupCustomers, lockKeys, parseCallNumber, nextBillingStatus, parseFilters, pickBillingPhone, planCampaign, summarizePlan, templateParamCount, templateParams,
  type BillingFilters, type CallLookup, type CallRecord, type Receivable,
} from "@/lib/billing/rules";
import { MODULES, PERMISSION_KEYS, moduleForPath, resolvePermissions } from "@/lib/permissions";
import { MENU_ITEMS } from "@/components/nav-items";

const TODAY = "2026-11-30";
const NOW = new Date("2026-11-30T15:00:00Z");

const title = (patch: Partial<Receivable>): Receivable => ({
  id: "t1", cpf: "11122233344", name: "MARIA DA SILVA", mobile: "(62) 99812-3344", phone: "", number: "936", installment: "6", due: "2026-11-10",
  amount: 334, paid: null, store: "LJ 13 OTICAS BRASIL", storeCode: "13", invoice: "f1", issuedAt: "2026-05-29", position: "Aberto", ...patch,
});

const filters = (patch: Partial<BillingFilters> = {}): BillingFilters => ({ dueFrom: "2026-01-01", dueTo: "2026-12-31", stage: "any", stores: [], ...patch });

/** Chamadas registradas: "título:chamada" → registro. */
const lookup = (records: Record<string, CallRecord> = {}): CallLookup => (titleId, callNumber) => records[`${titleId}:${callNumber}`];

describe("telefone da cobrança (validação estrita)", () => {
  it("aceita celular brasileiro e normaliza para 55 + DDD + 9 dígitos", () => {
    expect(checkBillingPhone("(62) 99812-3344")).toEqual({ ok: true, phone: "5562998123344" });
    expect(checkBillingPhone("+55 62 99812-3344")).toEqual({ ok: true, phone: "5562998123344" });
    expect(checkBillingPhone("062998123344")).toEqual({ ok: true, phone: "5562998123344" });
    // Celular antigo sem o nono dígito ganha o 9.
    expect(checkBillingPhone("62 8876-5432")).toEqual({ ok: true, phone: "5562988765432" });
  });

  it("recusa vazio, tamanho errado, DDD inexistente, fixo, sequência e número marcado sem WhatsApp", () => {
    expect(checkBillingPhone("")).toMatchObject({ ok: false, reason: "Sem telefone" });
    expect(checkBillingPhone("9876-5432")).toMatchObject({ ok: false, reason: "Tamanho inválido" });
    expect(checkBillingPhone("(20) 99876-5432")).toMatchObject({ ok: false, reason: "DDD inexistente" });
    expect(checkBillingPhone("(62) 3241-5566")).toMatchObject({ ok: false, reason: "Telefone fixo (sem WhatsApp)" });
    expect(checkBillingPhone("(62) 99999-9999")).toMatchObject({ ok: false, reason: "Sequência inválida" });
    expect(checkBillingPhone("(62) 91234-5678")).toMatchObject({ ok: false, reason: "Sequência inválida" });
    expect(checkBillingPhone("(62) 87654-3210")).toMatchObject({ ok: false });
    expect(checkBillingPhone("(62) 99812-3344", true)).toMatchObject({ ok: false, reason: "Marcado como sem WhatsApp" });
  });

  it("usa o fixo do cadastro quando o celular falta, e respeita a lista de números sem WhatsApp", () => {
    expect(pickBillingPhone("", "62 99812-3344")).toEqual({ ok: true, phone: "5562998123344" });
    expect(pickBillingPhone("123", "")).toMatchObject({ ok: false, reason: "Tamanho inválido" });
    expect(pickBillingPhone("62 99812-3344", "", (phone) => phone === "5562998123344")).toMatchObject({ ok: false });
  });

  it("número inválido nunca entra na fila: fica bloqueado com motivo invalid_phone", () => {
    const groups = groupCustomers([title({ mobile: "(62) 3241-5566", phone: "" })], filters(), TODAY, lookup());
    const plan = planCampaign(groups, { callNumber: 1, daysOverdue: 1, minIntervalDays: 0 }, NOW);
    expect(plan[0].status).toBe("ignored_invalid_phone");
    expect(plan[0].phone).toBeNull();
    expect(plan[0].reason).toMatch(/^invalid_phone/);
    expect(summarizePlan(plan)).toMatchObject({ found: 1, eligible: 0, invalidPhone: 1 });
  });
});

describe("anti-duplicidade", () => {
  it("título que já recebeu a chamada fica como duplicado (não reenvia)", () => {
    const groups = groupCustomers([title({})], filters(), TODAY, lookup({ "t1:1": { status: "delivered", sentAt: "2026-11-20T12:00:00Z" } }));
    const plan = planCampaign(groups, { callNumber: 1, daysOverdue: 1, minIntervalDays: 0 }, NOW);
    expect(plan[0].status).toBe("ignored_duplicate");
    expect(summarizePlan(plan).duplicate).toBe(1);
  });

  it("cliente com um título já cobrado e outro novo recebe só o novo", () => {
    const groups = groupCustomers([title({ id: "t1" }), title({ id: "t2", number: "937", due: "2026-11-15", amount: 100 })], filters(), TODAY,
      lookup({ "t1:1": { status: "sent", sentAt: "2026-11-20T12:00:00Z" } }));
    const plan = planCampaign(groups, { callNumber: 1, daysOverdue: 1, minIntervalDays: 0 }, NOW);
    expect(plan[0].status).toBe("eligible");
    expect(plan[0].titles.map((item) => item.id)).toEqual(["t2"]);
    expect(plan[0].amount).toBe(100);
  });

  it("trava no banco por (título, chamada) com ON CONFLICT DO NOTHING, conferida de novo na fila", () => {
    expect(lockKeys(["t1", "t2"], 2)).toEqual([{ titleId: "t1", callNumber: 2 }, { titleId: "t2", callNumber: 2 }]);
    const sql = readFileSync("prisma/financeiro-cobranca.sql", "utf8");
    expect(sql).toContain('PRIMARY KEY ("titleId", "callNumber")');
    expect(sql).toContain('"billing_dispatches_campaignId_cpf_key" ON billing_dispatches ("campaignId", cpf)');
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\b|DELETE FROM/i);
    const service = readFileSync("lib/billing/service.ts", "utf8");
    expect(service).toContain("ON CONFLICT DO NOTHING RETURNING");
    expect(service).toMatch(/updateMany\(\{ where: \{ id: next\.id, status: "pending" \}, data: \{ status: "sending" \} \}\)/);
    expect(service).toContain("billingTitleCall.count({ where: { dispatchId: next.id } })");
  });

  it("status do webhook nunca retrocede; falha só antes da entrega", () => {
    expect(nextBillingStatus("sent", "delivered")).toBe("delivered");
    expect(nextBillingStatus("delivered", "read")).toBe("read");
    expect(nextBillingStatus("read", "delivered")).toBeNull();
    expect(nextBillingStatus("sent", "failed")).toBe("failed");
    expect(nextBillingStatus("delivered", "failed")).toBeNull();
    expect(nextBillingStatus("ignored_duplicate", "sent")).toBeNull();
    expect(readFileSync("app/api/whatsapp/webhook/route.ts", "utf8")).toContain("applyBillingDispatchStatus(event)");
  });
});

describe("fluxo das 2 chamadas com modelos e filtros", () => {
  const rule1 = { callNumber: 1 as const, daysOverdue: 5, minIntervalDays: 0 };
  const rule2 = { callNumber: 2 as const, daysOverdue: 15, minIntervalDays: 7 };

  it("1ª chamada respeita o atraso mínimo da régua", () => {
    const groups = groupCustomers([title({ due: "2026-11-28" })], filters(), TODAY, lookup());
    expect(planCampaign(groups, rule1, NOW)[0].status).toBe("ignored_not_ready");
    const late = groupCustomers([title({ due: "2026-11-20" })], filters(), TODAY, lookup());
    expect(planCampaign(late, rule1, NOW)[0]).toMatchObject({ status: "eligible", phone: "5562998123344", daysLate: 10 });
  });

  it("2ª chamada exige a 1ª enviada e o intervalo mínimo (salvo opção explícita da campanha)", () => {
    const due = "2026-11-01"; // 29 dias de atraso
    const none = groupCustomers([title({ due })], filters(), TODAY, lookup());
    expect(planCampaign(none, rule2, NOW)[0].status).toBe("ignored_not_ready");
    expect(planCampaign(none, rule2, NOW, { allowSkip: true })[0].status).toBe("eligible");

    const recent = groupCustomers([title({ due })], filters(), TODAY, lookup({ "t1:1": { status: "delivered", sentAt: "2026-11-27T12:00:00Z" } }));
    expect(planCampaign(recent, rule2, NOW)[0].status).toBe("ignored_not_ready");

    const failed = groupCustomers([title({ due })], filters(), TODAY, lookup({ "t1:1": { status: "failed", sentAt: null } }));
    expect(planCampaign(failed, rule2, NOW)[0].status).toBe("ignored_not_ready");

    const ready = groupCustomers([title({ due })], filters(), TODAY, lookup({ "t1:1": { status: "read", sentAt: "2026-11-20T12:00:00Z" } }));
    expect(planCampaign(ready, rule2, NOW)[0].status).toBe("eligible");
    expect(ready[0].stage).toBe("call1");

    const done = groupCustomers([title({ due })], filters(), TODAY, lookup({ "t1:1": { status: "read", sentAt: "2026-11-01T12:00:00Z" }, "t1:2": { status: "sent", sentAt: "2026-11-25T12:00:00Z" } }));
    expect(planCampaign(done, rule2, NOW)[0].status).toBe("ignored_duplicate");
    expect(done[0].stage).toBe("call2");
  });

  it("filtros: período, emissão, loja, etapa, valor, dias em atraso e busca", () => {
    const items = [
      title({ id: "a", cpf: "1", name: "ANA", due: "2026-11-01", amount: 500, storeCode: "013", issuedAt: "2026-01-10" }),
      title({ id: "b", cpf: "2", name: "BRUNO", due: "2026-11-25", amount: 80, storeCode: "5", issuedAt: "2026-06-10" }),
      title({ id: "c", cpf: "3", name: "CARLA", due: "2026-10-01", amount: 200, storeCode: "5", issuedAt: "2026-03-01", paid: 50 }),
    ];
    const names = (patch: Partial<BillingFilters>, calls = lookup()) => groupCustomers(items, filters(patch), TODAY, calls).map((group) => group.name);
    expect(names({})).toEqual(["CARLA", "ANA", "BRUNO"]);
    expect(names({ dueFrom: "2026-11-01", dueTo: "2026-11-30" })).toEqual(["ANA", "BRUNO"]);
    expect(names({ issuedFrom: "2026-02-01", issuedTo: "2026-05-01" })).toEqual(["CARLA"]);
    expect(names({ stores: ["13"] })).toEqual(["ANA"]);
    expect(names({ minDaysLate: 20, maxDaysLate: 40 })).toEqual(["ANA"]);
    expect(names({ minAmount: 100, maxAmount: 400 })).toEqual(["CARLA"]);
    expect(groupCustomers(items, filters({ minAmount: 100, maxAmount: 400 }), TODAY, lookup())[0].amount).toBe(150);
    expect(names({ search: "bru" })).toEqual(["BRUNO"]);
    const calls = lookup({ "a:1": { status: "sent", sentAt: "2026-11-05T12:00:00Z" } });
    expect(names({ stage: "call1" }, calls)).toEqual(["ANA"]);
    expect(names({ stage: "none" }, calls)).toEqual(["CARLA", "BRUNO"]);
  });

  it("filtros inválidos são recusados com mensagem", () => {
    expect(parseFilters({})).toMatchObject({ ok: false });
    expect(parseFilters({ dueFrom: "2026-12-01", dueTo: "2026-11-01" })).toMatchObject({ ok: false });
    expect(parseFilters({ dueFrom: "2024-01-01", dueTo: "2026-11-01" })).toMatchObject({ ok: false });
    const parsed = parseFilters({ dueFrom: "2026-01-01", dueTo: "2026-11-30", stores: ["013", "5", "5"], stage: "call2", minAmount: "", maxDaysLate: "30" });
    expect(parsed).toMatchObject({ ok: true, filters: { stores: ["13", "5"], stage: "call2", minAmount: null, maxDaysLate: 30 } });
  });

  it("variáveis do modelo: nome, loja, valor, vencimento e referência na ordem configurada", () => {
    const groups = groupCustomers([title({ id: "t1" }), title({ id: "t2", number: "937", installment: "1", due: "2026-11-05", amount: 66 })], filters(), TODAY, lookup());
    const [item] = planCampaign(groups, rule1, NOW);
    const params = templateParams(["nome", "loja", "valor", "vencimento", "referencia"], item, "Óticas Brasil Centro");
    expect(params).toEqual(["Maria", "Óticas Brasil Centro", "R$ 400,00", "05/11/2026", "937/1, 936/6"]);
    const body = "Olá {{1}}, sua parcela na {{2}} de {{3}} venceu em {{4}} (ref. {{5}}).";
    expect(templateParamCount(body)).toBe(5);
    expect(fillTemplate(body, params)).toBe("Olá Maria, sua parcela na Óticas Brasil Centro de R$ 400,00 venceu em 05/11/2026 (ref. 937/1, 936/6).");
  });
});

describe("menu Financeiro e RBAC", () => {
  it("4 subitens no menu, todos sob o módulo financeiro", () => {
    const hrefs = ["/financeiro/regua", "/financeiro/campanhas", "/financeiro/inadimplentes", "/financeiro/logs"];
    for (const href of hrefs) {
      expect(MENU_ITEMS.some((item) => item.href === href)).toBe(true);
      expect(moduleForPath(href)).toBe("financeiro");
    }
    expect(MODULES.find((module) => module.key === "financeiro")?.group).toBe("Financeiro");
    expect(readFileSync("components/nav-items.ts", "utf8")).toContain('{ id: "financeiro", label: "Financeiro"');
  });

  it("ações de configurar a régua e disparar ficam desligadas para cargos existentes; admin pode", () => {
    expect(PERMISSION_KEYS).toContain("financeiro.regua");
    expect(PERMISSION_KEYS).toContain("financeiro.disparar");
    expect(resolvePermissions("user", { campanhas: true })["financeiro.disparar"]).toBe(false);
    expect(resolvePermissions("user", { campanhas: true }).financeiro).toBe(false);
    expect(resolvePermissions("admin", {})["financeiro.disparar"]).toBe(true);
    expect(readFileSync("app/api/financeiro/campanhas/route.ts", "utf8")).toContain('requirePermission("financeiro.disparar")');
    expect(readFileSync("app/api/financeiro/regua/route.ts", "utf8")).toContain('requirePermission("financeiro.regua")');
  });
});

describe("etapas extras da régua (3ª chamada em diante)", () => {
  it("3ª chamada exige a 2ª entregue e o intervalo cumprido", () => {
    const sent = (sentAt: string): CallRecord => ({ status: "delivered", sentAt });
    const rule = { callNumber: 3, daysOverdue: 10, minIntervalDays: 5 };
    const without2 = groupCustomers([title({})], filters(), TODAY, lookup({ "t1:1": sent("2026-11-11T12:00:00Z") }));
    expect(planCampaign(without2, rule, NOW)[0].status).toBe("ignored_not_ready");
    const recent2 = groupCustomers([title({})], filters(), TODAY, lookup({ "t1:1": sent("2026-11-11T12:00:00Z"), "t1:2": sent("2026-11-28T12:00:00Z") }));
    expect(planCampaign(recent2, rule, NOW)[0].reason).toContain("2ª chamada");
    const ready = groupCustomers([title({})], filters(), TODAY, lookup({ "t1:1": sent("2026-11-11T12:00:00Z"), "t1:2": sent("2026-11-20T12:00:00Z") }));
    expect(planCampaign(ready, rule, NOW)[0].status).toBe("eligible");
    expect(ready[0].stage).toBe("call2");
    const done = groupCustomers([title({})], filters(), TODAY, lookup({ "t1:2": sent("2026-11-20T12:00:00Z"), "t1:3": sent("2026-11-29T12:00:00Z") }));
    expect(planCampaign(done, rule, NOW)[0].status).toBe("ignored_duplicate");
  });

  it("número de chamada limitado a MAX_CALLS", () => {
    expect(parseCallNumber("3")).toBe(3);
    expect(parseCallNumber(0)).toBeNull();
    expect(parseCallNumber(MAX_CALLS + 1)).toBeNull();
    expect(parseCallNumber("2.5")).toBeNull();
  });
});

describe("régua automática e modelos por marca", () => {
  it("roda uma vez por dia, a partir do horário e dentro da janela", async () => {
    const { autoRunDue, parseAutoSettings } = await import("@/lib/billing/rules");
    const settings = parseAutoSettings({ enabled: true, sendTime: "09:00", maxDaysLate: 60 });
    expect(autoRunDue(settings, { day: "2026-12-11", hour: 8, minute: 59 }, null)).toBe(false);
    expect(autoRunDue(settings, { day: "2026-12-11", hour: 9, minute: 0 }, null)).toBe(true);
    expect(autoRunDue(settings, { day: "2026-12-11", hour: 9, minute: 30 }, "2026-12-11")).toBe(false);
    expect(autoRunDue(settings, { day: "2026-12-11", hour: 12, minute: 0 }, null)).toBe(false);
    expect(autoRunDue({ ...settings, enabled: false }, { day: "2026-12-11", hour: 9, minute: 5 }, null)).toBe(false);
  });
  it("valida horário e trava de atraso", async () => {
    const { parseAutoSettings } = await import("@/lib/billing/rules");
    expect(parseAutoSettings({ sendTime: "25:00", maxDaysLate: 9999 })).toEqual({ enabled: false, sendTime: "09:00", maxDaysLate: 365 });
    expect(parseAutoSettings({ enabled: true, sendTime: "14:30", maxDaysLate: null })).toEqual({ enabled: true, sendTime: "14:30", maxDaysLate: null });
  });
  it("trava tira o cliente inteiro acima do limite", async () => {
    const { withinMaxDaysLate } = await import("@/lib/billing/rules");
    expect(withinMaxDaysLate({ daysLate: 61 }, 60)).toBe(false);
    expect(withinMaxDaysLate({ daysLate: 60 }, 60)).toBe(true);
    expect(withinMaxDaysLate({ daysLate: 400 }, null)).toBe(true);
  });
  it("modelo enviado segue a marca escolhida na etapa", async () => {
    const { brandMessage } = await import("@/lib/billing/rules");
    const stage = { templateName: "ob", templateLanguage: "pt_BR", variables: ["nome" as const], zeisTemplateName: "zeis", zeisTemplateLanguage: "pt_BR", zeisVariables: ["valor" as const], brand: "zeis" as const };
    expect(brandMessage(stage)).toEqual({ brand: "zeis", templateName: "zeis", templateLanguage: "pt_BR", variables: ["valor"] });
    expect(brandMessage(stage, "oticas").templateName).toBe("ob");
  });
});
