/**
 * Assistente "Nova campanha de cobrança" (mesmo fluxo do "Nova campanha" do Marketing), sem banco nem React:
 * validação de cada etapa, modelo padrão da chamada (Régua), ajuste das variáveis ao modelo, prévia ao vivo e
 * corpo enviado à API. Testado em tests/billing-wizard.test.ts.
 */
import { fillTemplate, TEMPLATE_VARIABLES, type CallNumber, type PlanSummary, type TemplateVariable } from "@/lib/billing/rules";

export type WizardStage = { callNumber: CallNumber; templateName: string | null; templateLanguage: string; variables: TemplateVariable[]; daysOverdue: number; minIntervalDays: number; isActive: boolean };
export type WizardTemplate = { name: string; language: string; body: string; params: number; headerText?: string | null; footer?: string | null; buttons?: string[] };

export type BillingWizardState = {
  name: string;
  callNumber: CallNumber;
  allowSkip: boolean;
  /** Resumo da auditoria do público (null = ainda calculando ou com erro). */
  audience: PlanSummary | null;
  template: WizardTemplate | null;
  variables: TemplateVariable[];
};

export const BILLING_STEPS = ["Identificação e chamada", "Público e filtros", "Mensagem", "Revisão e disparo"] as const;

/** Erro da etapa (texto para a tela) ou "" quando pode avançar. */
export function validateBillingStep(step: number, state: BillingWizardState): string {
  if (step === 1) return state.name.trim() ? "" : "Dê um nome para a campanha.";
  if (step === 2) {
    if (!state.audience) return "Aguarde o cálculo do público.";
    return state.audience.eligible ? "" : "Nenhum cliente apto com esses filtros: ajuste o período, a loja ou a chamada.";
  }
  if (step === 3) {
    if (!state.template) return "Escolha o modelo aprovado pela Meta.";
    if (state.variables.length !== state.template.params) return `O modelo pede ${state.template.params} variável(is).`;
    return "";
  }
  return validateBillingStep(1, state) || validateBillingStep(2, state) || validateBillingStep(3, state);
}

/** Modelo e variáveis padrão da chamada escolhida (configurados na Régua), quando existem e estão aprovados. */
export function stageDefaults(stages: WizardStage[], templates: WizardTemplate[], callNumber: CallNumber) {
  const stage = stages.find((item) => item.callNumber === callNumber) ?? null;
  const template = stage?.templateName ? templates.find((item) => item.name === stage.templateName && item.language === stage.templateLanguage) ?? null : null;
  return { stage, template, variables: template ? fitVariables(stage?.variables ?? [], template.params) : [] };
}

const DEFAULT_ORDER: TemplateVariable[] = ["nome", "valor", "vencimento", "loja", "referencia", "dias_atraso", "parcelas", "nome_completo"];

/** Mantém o que já foi mapeado e completa/corta até o número de variáveis do modelo. */
export function fitVariables(current: TemplateVariable[], count: number): TemplateVariable[] {
  const next = current.slice(0, count);
  for (const key of DEFAULT_ORDER) {
    if (next.length >= count) break;
    if (!next.includes(key)) next.push(key);
  }
  while (next.length < count) next.push("nome");
  return next;
}

/** Dados de exemplo quando a base filtrada ainda não trouxe um cliente apto. */
export const EXAMPLE_VALUES: Record<TemplateVariable, string> = {
  nome: "Maria", nome_completo: "Maria Souza", loja: "Óticas Brasil Centro", valor: "R$ 350,00", vencimento: "10/11/2026",
  dias_atraso: "20", referencia: "12345/2", parcelas: "1",
};

/** Corpo do modelo preenchido com os dados reais do primeiro cliente apto (ou o exemplo). */
export function livePreview(template: WizardTemplate | null, variables: TemplateVariable[], sample: Partial<Record<TemplateVariable, string>> | null) {
  if (!template) return "";
  const values = { ...EXAMPLE_VALUES, ...(sample ?? {}) };
  return fillTemplate(template.body, variables.map((key) => values[key] || "-"));
}

export const variableLabel = (key: TemplateVariable) => TEMPLATE_VARIABLES.find((item) => item.key === key)?.label ?? key;

/** Corpo do POST (prévia e criação): mesmo payload validado pela API, com a trava anti-duplicidade no servidor. */
export function campaignPayload(state: BillingWizardState, filters: unknown, audienceOnly = false) {
  return {
    name: state.name.trim(),
    callNumber: state.callNumber,
    allowSkip: state.callNumber === 2 && state.allowSkip,
    filters,
    ...(state.template ? { templateName: state.template.name, templateLanguage: state.template.language, variables: state.variables } : {}),
    ...(audienceOnly ? { audienceOnly: true } : {}),
  };
}
