import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { templateParams, variableValues, type PlanSummary } from "@/lib/billing/rules";
import {
  campaignPayload, EXAMPLE_VALUES, fitVariables, livePreview, stageDefaults, validateBillingStep, type BillingWizardState, type WizardStage, type WizardTemplate,
} from "@/lib/billing/wizard";

const summary = (patch: Partial<PlanSummary> = {}): PlanSummary => ({ found: 10, eligible: 6, invalidPhone: 2, duplicate: 1, duplicatePhone: 0, notReady: 1, amount: 2100, ...patch });
const lembrete: WizardTemplate = { name: "cobranca_lembrete", language: "pt_BR", body: "Olá {{1}}, consta {{2}} vencido em {{3}} na {{4}}.", params: 4 };
const segunda: WizardTemplate = { name: "cobranca_segunda", language: "pt_BR", body: "{{1}}, seu título {{2}} segue em aberto.", params: 2 };
const stages: WizardStage[] = [
  { callNumber: 1, templateName: "cobranca_lembrete", templateLanguage: "pt_BR", variables: ["nome", "valor", "vencimento", "loja"], daysOverdue: 1, minIntervalDays: 0, isActive: true },
  { callNumber: 2, templateName: null, templateLanguage: "pt_BR", variables: [], daysOverdue: 15, minIntervalDays: 7, isActive: false },
];
const base: BillingWizardState = { name: "Cobrança 30/11", callNumber: 1, allowSkip: false, audience: summary(), template: lembrete, variables: ["nome", "valor", "vencimento", "loja"] };

describe("assistente da campanha de cobrança: etapas", () => {
  it("valida cada etapa como no Nova campanha do Marketing", () => {
    expect(validateBillingStep(1, { ...base, name: "  " })).toMatch(/nome/);
    expect(validateBillingStep(2, { ...base, audience: null })).toMatch(/Aguarde/);
    expect(validateBillingStep(2, { ...base, audience: summary({ eligible: 0 }) })).toMatch(/Nenhum cliente apto/);
    expect(validateBillingStep(3, { ...base, template: null })).toMatch(/modelo/);
    expect(validateBillingStep(3, { ...base, variables: ["nome"] })).toMatch(/4 variável/);
    expect(validateBillingStep(4, base)).toBe("");
  });

  it("chamada escolhida preenche o modelo padrão da régua (ou nada, quando não há)", () => {
    expect(stageDefaults(stages, [lembrete, segunda], 1)).toMatchObject({ template: lembrete, variables: ["nome", "valor", "vencimento", "loja"] });
    expect(stageDefaults(stages, [lembrete, segunda], 2)).toMatchObject({ template: null, variables: [] });
    // Modelo da régua não aprovado/sumido da Meta: não preenche.
    expect(stageDefaults(stages, [segunda], 1).template).toBeNull();
  });

  it("troca manual de modelo ajusta as variáveis ao número de {{n}}", () => {
    expect(fitVariables(["nome", "valor", "vencimento", "loja"], 2)).toEqual(["nome", "valor"]);
    expect(fitVariables(["loja"], 3)).toEqual(["loja", "nome", "valor"]);
    expect(fitVariables([], 0)).toEqual([]);
  });
});

describe("variáveis financeiras e prévia ao vivo", () => {
  const item = {
    group: { name: "MARIA DA SILVA SOUZA" }, amount: 350.5, oldestDue: "2026-11-10", daysLate: 20,
    titles: [{ number: "12345", installment: "2" }, { number: "12346", installment: null }],
  } as unknown as Parameters<typeof variableValues>[0];

  it("valores reais do cliente: nome, loja, valor, vencimento, referência do título/parcela", () => {
    const values = variableValues(item, "Óticas Brasil Centro");
    expect(values).toMatchObject({ nome: "Maria", nome_completo: "Maria Da Silva Souza", loja: "Óticas Brasil Centro", vencimento: "10/11/2026", dias_atraso: "20", referencia: "12345/2, 12346", parcelas: "2" });
    expect(values.valor).toMatch(/R\$\s350,50/);
    // O envio usa exatamente os mesmos valores da prévia.
    expect(templateParams(["nome", "valor", "loja"], item, "Óticas Brasil Centro")).toEqual([values.nome, values.valor, values.loja]);
  });

  it("balão do WhatsApp preenchido com o primeiro cliente apto (ou dados de exemplo)", () => {
    const real = variableValues(item, "Óticas Brasil Centro");
    expect(livePreview(lembrete, base.variables, real)).toBe(`Olá Maria, consta ${real.valor} vencido em 10/11/2026 na Óticas Brasil Centro.`);
    expect(livePreview(lembrete, base.variables, null)).toBe(`Olá ${EXAMPLE_VALUES.nome}, consta ${EXAMPLE_VALUES.valor} vencido em ${EXAMPLE_VALUES.vencimento} na ${EXAMPLE_VALUES.loja}.`);
    expect(livePreview(null, [], null)).toBe("");
  });
});

describe("payload e garantias do servidor", () => {
  it("mesmo payload validado pela API; 2ª sem a 1ª só quando marcado; prévia do público sem exigir modelo", () => {
    const filters = { dueFrom: "2026-01-01", dueTo: "2026-11-29" };
    expect(campaignPayload(base, filters)).toEqual({ name: "Cobrança 30/11", callNumber: 1, allowSkip: false, filters, templateName: "cobranca_lembrete", templateLanguage: "pt_BR", variables: ["nome", "valor", "vencimento", "loja"] });
    expect(campaignPayload({ ...base, allowSkip: true }, filters).allowSkip).toBe(false);
    expect(campaignPayload({ ...base, callNumber: 2, allowSkip: true, template: null }, filters, true)).toEqual({ name: "Cobrança 30/11", callNumber: 2, allowSkip: true, filters, audienceOnly: true });
  });

  it("trava anti-duplicidade e checagem do modelo continuam no servidor; modal usa o assistente do Marketing", () => {
    const service = readFileSync("lib/billing/service.ts", "utf8");
    expect(service).toContain("ON CONFLICT DO NOTHING");
    expect(service).toContain("if (audienceOnly) return");
    expect(service.indexOf("if (audienceOnly) return")).toBeLessThan(service.indexOf("await checkTemplate(templateName, templateLanguage, variables);\n  return { template"));
    const page = readFileSync("app/financeiro/campanhas/page.tsx", "utf8");
    for (const part of ['size="campaign-wizard"', "<Stepper", "WizardSection", "WhatsAppPreview", "ReviewItem", "audienceOnly"]) expect(page).toContain(part);
    expect(page).toContain("Número inválido");
    expect(page).toContain("Já receberam");
  });
});
