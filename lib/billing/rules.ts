/**
 * Regras puras da cobrança (Financeiro): telefone válido, filtros, as 2 chamadas da régua, trava anti-duplicidade e
 * variáveis do modelo da Meta. Sem banco: testado em tests/billing-rules.test.ts.
 */

/** Título a receber em aberto vindo do VMSet (/receivables). */
export type Receivable = {
  id: string;
  cpf: string;
  name: string;
  mobile: string;
  phone: string;
  number: string;
  installment: string;
  due: string | null;
  amount: number;
  paid: number | null;
  store: string;
  storeCode: string;
  invoice: string;
  issuedAt: string | null;
  position: string;
};

/** Etapa (chamada) da régua: 1ª, 2ª e as etapas extras criadas pelo usuário, em sequência até MAX_CALLS. */
export type CallNumber = number;
export const MAX_CALLS = 6;
export const CALL_NUMBERS: readonly CallNumber[] = [1, 2];
export const callLabel = (callNumber: number) => `${callNumber}ª chamada`;
export const CALL_LABEL: Record<number, string> = Object.fromEntries(Array.from({ length: MAX_CALLS }, (_, index) => [index + 1, callLabel(index + 1)]));
/** Número de chamada válido (1..MAX_CALLS) ou null. */
export const parseCallNumber = (value: unknown): CallNumber | null => {
  const number = Number(value);
  return Number.isInteger(number) && number >= 1 && number <= MAX_CALLS ? number : null;
};

// ---------------------------------------------------------------- modelos por marca

/** Cada chamada tem um modelo da Óticas Brasil e um da Zeis; `brand` da etapa diz qual vai ao cliente. */
export type BillingBrand = "oticas" | "zeis";
export const BILLING_BRANDS: readonly { id: BillingBrand; label: string }[] = [
  { id: "oticas", label: "Óticas Brasil" },
  { id: "zeis", label: "Zeis" },
];
export const brandLabel = (brand: string | null | undefined) => BILLING_BRANDS.find((item) => item.id === brand)?.label ?? "Modelo avulso";
export const parseBrand = (value: unknown): BillingBrand | null => (value === "oticas" || value === "zeis" ? value : null);

/** Mensagem de uma marca na etapa (a da Óticas Brasil usa os campos originais). */
export type BrandMessage = { brand: BillingBrand; templateName: string | null; templateLanguage: string; variables: TemplateVariable[] };
export type StageMessages = {
  templateName: string | null; templateLanguage: string; variables: TemplateVariable[];
  zeisTemplateName: string | null; zeisTemplateLanguage: string; zeisVariables: TemplateVariable[];
  brand: BillingBrand;
};
export function brandMessage(stage: StageMessages, brand: BillingBrand = stage.brand): BrandMessage {
  return brand === "zeis"
    ? { brand, templateName: stage.zeisTemplateName, templateLanguage: stage.zeisTemplateLanguage, variables: stage.zeisVariables }
    : { brand, templateName: stage.templateName, templateLanguage: stage.templateLanguage, variables: stage.variables };
}

// ---------------------------------------------------------------- régua automática

export type AutoReguaSettings = {
  /** Liga o disparo diário das etapas ativas. */
  enabled: boolean;
  /** Horário de Brasília (HH:MM) do disparo diário. */
  sendTime: string;
  /** Trava: cliente com algum título vencido há mais que isto não recebe cobrança automática (null = sem limite). */
  maxDaysLate: number | null;
};
export const DEFAULT_AUTO_REGUA: AutoReguaSettings = { enabled: false, sendTime: "09:00", maxDaysLate: 60 };
/** Depois do horário, a régua ainda roda por esta janela (ex.: servidor reiniciando); fora dela espera o dia seguinte. */
export const AUTO_WINDOW_MINUTES = 180;
export const MAX_AUTO_DAYS_LATE = 365;

export function parseAutoSettings(raw: unknown): AutoReguaSettings {
  const input = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const time = typeof input.sendTime === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(input.sendTime) ? input.sendTime : DEFAULT_AUTO_REGUA.sendTime;
  const max = input.maxDaysLate === null ? null : Math.round(Number(input.maxDaysLate ?? DEFAULT_AUTO_REGUA.maxDaysLate));
  return {
    enabled: input.enabled === true,
    sendTime: time,
    maxDaysLate: max === null || !Number.isFinite(max) ? null : Math.min(MAX_AUTO_DAYS_LATE, Math.max(1, max)),
  };
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** A régua automática deve rodar agora? Uma vez por dia, a partir do horário e dentro da janela. */
export function autoRunDue(settings: AutoReguaSettings, clock: { day: string; hour: number; minute: number }, lastRunDay: string | null) {
  if (!settings.enabled || lastRunDay === clock.day) return false;
  const now = clock.hour * 60 + clock.minute;
  const start = minutesOf(settings.sendTime);
  return now >= start && now < start + AUTO_WINDOW_MINUTES;
}

/** Trava da régua automática: o cliente sai inteiro se algum título passou do limite de atraso. */
export const withinMaxDaysLate = (group: Pick<CustomerGroup, "daysLate">, maxDaysLate: number | null | undefined) =>
  maxDaysLate === null || maxDaysLate === undefined || group.daysLate <= maxDaysLate;

// ---------------------------------------------------------------- telefone

/** DDDs válidos no Brasil (Anatel). */
const DDDS = new Set([
  11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 24, 27, 28, 31, 32, 33, 34, 35, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48, 49,
  51, 53, 54, 55, 61, 62, 63, 64, 65, 66, 67, 68, 69, 71, 73, 74, 75, 77, 79, 81, 82, 83, 84, 85, 86, 87, 88, 89,
  91, 92, 93, 94, 95, 96, 97, 98, 99,
]);

export type PhoneCheck = { ok: true; phone: string } | { ok: false; reason: string };

/**
 * Normaliza qualquer telefone para formato canônico numérico (55 + DDD + 9 dígitos), ou null se inválido.
 */
export function normalizeBillingPhone(raw: string | null | undefined): string | null {
  const check = checkBillingPhone(raw);
  return check.ok ? check.phone : null;
}

/**
 * Celular brasileiro apto para WhatsApp, em E.164 sem "+" (55 + DDD + 9 dígitos). Recusa vazio, tamanho errado,
 * DDD inexistente, fixo (sem WhatsApp), sequências (99999999, 12345678) e número marcado como sem WhatsApp.
 */
export function checkBillingPhone(raw: string | null | undefined, flaggedInvalid = false): PhoneCheck {
  let digits = (raw ?? "").replace(/\D/g, "");
  if (!digits) return { ok: false, reason: "Sem telefone" };
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = digits.slice(1);
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) digits = digits.slice(2);
  if (digits.length !== 10 && digits.length !== 11) return { ok: false, reason: "Tamanho inválido" };
  const ddd = Number(digits.slice(0, 2));
  if (!DDDS.has(ddd)) return { ok: false, reason: "DDD inexistente" };
  let local = digits.slice(2);
  if (local.length === 11 - 2) {
    if (local[0] !== "9") return { ok: false, reason: "Celular sem o 9 inicial" };
  } else if (/^[6-9]/.test(local)) {
    local = `9${local}`; // celular antigo sem o nono dígito
  } else {
    return { ok: false, reason: "Telefone fixo (sem WhatsApp)" };
  }
  const body = local.slice(1);
  if (/^(\d)\1+$/.test(body) || "0123456789".includes(body) || "9876543210".includes(body)) return { ok: false, reason: "Sequência inválida" };
  if (flaggedInvalid) return { ok: false, reason: "Marcado como sem WhatsApp" };
  return { ok: true, phone: `55${ddd}${local}` };
}

/** Celular primeiro; se não servir, o telefone fixo do cadastro (que ainda pode ser celular). */
export function pickBillingPhone(mobile: string | null | undefined, phone: string | null | undefined, isFlagged: (phone: string) => boolean = () => false) {
  const first = checkBillingPhone(mobile);
  if (first.ok) return isFlagged(first.phone) ? checkBillingPhone(mobile, true) : first;
  const second = checkBillingPhone(phone);
  if (second.ok) return isFlagged(second.phone) ? checkBillingPhone(phone, true) : second;
  return first.ok === false && (mobile ?? "").replace(/\D/g, "") ? first : second;
}

// ---------------------------------------------------------------- filtros

export type StageFilter = "any" | "none" | "call1" | "call2";
export type BillingFilters = {
  dueFrom: string;
  dueTo: string;
  issuedFrom?: string | null;
  issuedTo?: string | null;
  stores?: string[];
  stage?: StageFilter;
  minDaysLate?: number | null;
  maxDaysLate?: number | null;
  minAmount?: number | null;
  maxAmount?: number | null;
  search?: string | null;
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_RANGE_DAYS = 400;

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

const num = (value: unknown) => (value === null || value === undefined || value === "" ? null : Number.isFinite(Number(value)) ? Number(value) : null);

/** Filtros da tela → filtros válidos (ou o erro para o usuário). */
export function parseFilters(raw: unknown): { ok: true; filters: BillingFilters } | { ok: false; error: string } {
  const input = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const dueFrom = String(input.dueFrom ?? "");
  const dueTo = String(input.dueTo ?? "");
  if (!ISO.test(dueFrom) || !ISO.test(dueTo) || dueFrom > dueTo) return { ok: false, error: "Informe o período de vencimento (início e fim)." };
  if (daysBetween(dueFrom, dueTo) > MAX_RANGE_DAYS) return { ok: false, error: `Período de vencimento de até ${MAX_RANGE_DAYS} dias.` };
  const issuedFrom = ISO.test(String(input.issuedFrom ?? "")) ? String(input.issuedFrom) : null;
  const issuedTo = ISO.test(String(input.issuedTo ?? "")) ? String(input.issuedTo) : null;
  const stage = (["any", "none", "call1", "call2"] as const).find((value) => value === input.stage) ?? "any";
  const stores = Array.isArray(input.stores) ? [...new Set(input.stores.map((code) => String(code).trim().replace(/^0+(?=\d)/, "")).filter(Boolean))].slice(0, 200) : [];
  return {
    ok: true,
    filters: {
      dueFrom, dueTo, issuedFrom, issuedTo, stores, stage,
      minDaysLate: num(input.minDaysLate), maxDaysLate: num(input.maxDaysLate),
      minAmount: num(input.minAmount), maxAmount: num(input.maxAmount),
      search: typeof input.search === "string" && input.search.trim() ? input.search.trim().slice(0, 80) : null,
    },
  };
}

// ---------------------------------------------------------------- agrupamento e chamadas

/** Chamadas já registradas por título: (título, chamada) → dados do envio que trava. */
export type CallRecord = { status: string; sentAt: string | null };
export type CallLookup = (titleId: string, callNumber: CallNumber) => CallRecord | undefined;

/** Envio que conta como "a chamada saiu" (para a ordem/intervalo da 2ª chamada). */
export const DELIVERED_LIKE = new Set(["sent", "delivered", "read"]);

export type StageRule = { callNumber: CallNumber; daysOverdue: number; minIntervalDays: number };

export type TitleView = Receivable & {
  daysLate: number;
  /** Dias desde o vencimento com sinal (negativo = vence em N dias). Gatilho "X dias antes do vencimento". */
  daysFromDue?: number;
  calls: Partial<Record<CallNumber, CallRecord>>;
};

export type CustomerGroup = {
  cpf: string;
  name: string;
  mobile: string;
  phone: string;
  storeCode: string;
  store: string;
  titles: TitleView[];
  amount: number;
  oldestDue: string | null;
  daysLate: number;
  /** Etapa atual do cliente: maior chamada já enviada em algum título. */
  stage: "none" | "call1" | "call2";
};

/** Chamadas registradas do título (1..MAX_CALLS), só as que existem. */
function titleCalls(titleId: string, calls: CallLookup): Partial<Record<CallNumber, CallRecord>> {
  const result: Partial<Record<CallNumber, CallRecord>> = {};
  for (let number = 1; number <= MAX_CALLS; number += 1) {
    const call = calls(titleId, number);
    if (call) result[number] = call;
  }
  return result;
}

const onlyDigits = (value: string) => value.replace(/\D/g, "");
const normalizeText = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Títulos → clientes (por CPF), aplicando os filtros de título e de cliente. */
export function groupCustomers(receivables: Receivable[], filters: BillingFilters, today: string, calls: CallLookup): CustomerGroup[] {
  const byCpf = new Map<string, CustomerGroup>();
  for (const title of receivables) {
    if (!title.due || !title.cpf) continue;
    if (title.due < filters.dueFrom || title.due > filters.dueTo) continue;
    if (filters.issuedFrom && (!title.issuedAt || title.issuedAt < filters.issuedFrom)) continue;
    if (filters.issuedTo && (!title.issuedAt || title.issuedAt > filters.issuedTo)) continue;
    const storeCode = (title.storeCode ?? "").replace(/^0+(?=\d)/, "");
    if (filters.stores?.length && !filters.stores.includes(storeCode)) continue;
    const daysFromDue = daysBetween(title.due, today);
    const daysLate = Math.max(0, daysFromDue);
    if (filters.minDaysLate !== null && filters.minDaysLate !== undefined && daysLate < filters.minDaysLate) continue;
    if (filters.maxDaysLate !== null && filters.maxDaysLate !== undefined && daysLate > filters.maxDaysLate) continue;
    const open = Math.max(0, Math.round(((title.amount ?? 0) - (title.paid ?? 0)) * 100) / 100) || title.amount;
    const view: TitleView = { ...title, storeCode, amount: open, daysLate, daysFromDue, calls: titleCalls(title.id, calls) };
    const group = byCpf.get(title.cpf) ?? { cpf: title.cpf, name: title.name, mobile: title.mobile, phone: title.phone, storeCode, store: title.store, titles: [], amount: 0, oldestDue: null, daysLate: 0, stage: "none" as const };
    group.titles.push(view);
    if (!group.mobile && title.mobile) group.mobile = title.mobile;
    if (!group.phone && title.phone) group.phone = title.phone;
    byCpf.set(title.cpf, group);
  }
  const groups: CustomerGroup[] = [];
  for (const group of byCpf.values()) {
    group.titles.sort((a, b) => (a.due ?? "").localeCompare(b.due ?? ""));
    group.amount = Math.round(group.titles.reduce((sum, title) => sum + title.amount, 0) * 100) / 100;
    group.oldestDue = group.titles[0]?.due ?? null;
    group.daysLate = Math.max(...group.titles.map((title) => title.daysLate));
    // A loja do cliente é a do título mais antigo (o que puxa a cobrança).
    group.storeCode = group.titles[0]?.storeCode ?? group.storeCode;
    group.store = group.titles[0]?.store ?? group.store;
    // "call2" = recebeu a 2ª chamada ou uma etapa posterior.
    const highest = Math.max(0, ...group.titles.flatMap((title) => Object.keys(title.calls).map(Number)));
    group.stage = highest >= 2 ? "call2" : highest === 1 ? "call1" : "none";
    if (filters.stage && filters.stage !== "any" && group.stage !== filters.stage) continue;
    if (filters.minAmount !== null && filters.minAmount !== undefined && group.amount < filters.minAmount) continue;
    if (filters.maxAmount !== null && filters.maxAmount !== undefined && group.amount > filters.maxAmount) continue;
    if (filters.search) {
      const term = normalizeText(filters.search);
      const digits = onlyDigits(filters.search);
      if (!normalizeText(group.name).includes(term) && !(digits.length >= 3 && group.cpf.includes(digits))) continue;
    }
    groups.push(group);
  }
  return groups.sort((a, b) => b.daysLate - a.daysLate || b.amount - a.amount);
}

export type TitleBlock = "duplicate" | "not_ready";

/**
 * O título pode receber a chamada `rule.callNumber` agora?
 * - mesma chamada já registrada → "duplicate" (nunca a mesma cobrança 2 vezes);
 * - atraso abaixo do mínimo da etapa → "not_ready";
 * - 2ª chamada sem a 1ª enviada, ou antes do intervalo mínimo → "not_ready" (salvo allowSkip explícito da campanha).
 */
export function titleEligibility(title: TitleView, rule: StageRule, now: Date, allowSkip = false): true | TitleBlock {
  if (title.calls[rule.callNumber]) return "duplicate";
  // daysOverdue negativo = "N dias antes do vencimento" (lembrete); positivo = dias de atraso.
  if ((title.daysFromDue ?? title.daysLate) < rule.daysOverdue) return "not_ready";
  if (rule.callNumber > 1 && !allowSkip) {
    const first = title.calls[rule.callNumber - 1];
    if (!first || !DELIVERED_LIKE.has(first.status) || !first.sentAt) return "not_ready";
    const elapsed = (now.getTime() - Date.parse(first.sentAt)) / 86_400_000;
    if (elapsed < rule.minIntervalDays) return "not_ready";
  }
  return true;
}

export type PlanStatus = "eligible" | "ignored_invalid_phone" | "ignored_duplicate" | "ignored_not_ready";

export type PlannedDispatch = {
  group: CustomerGroup;
  status: PlanStatus;
  reason: string | null;
  phone: string | null;
  titles: TitleView[];
  amount: number;
  oldestDue: string | null;
  daysLate: number;
};

/**
 * Plano da campanha por cliente: telefone inválido nunca entra na fila (motivo invalid_phone); cliente sem título
 * apto fica como duplicado (já recebeu esta chamada) ou fora da régua (atraso/ordem/intervalo).
 * Trava estrita por telefone: o mesmo número nunca é enfileirado 2 vezes para a mesma chamada (mesmo em títulos/CPFs diferentes).
 */
export function planCampaign(
  groups: CustomerGroup[] | Receivable[],
  rule: StageRule | CallNumber,
  now?: Date,
  options: {
    allowSkip?: boolean;
    isFlagged?: (phone: string) => boolean;
    alreadyCalledPhones?: Set<string>;
  } | undefined = {},
  alreadyCalledPhonesLegacy?: Set<string>
): PlannedDispatch[] {
  const seenPhonesInPlan = new Set<string>();
  let normalizedRule: StageRule;
  let normalizedOptions = options ?? {};
  let normalizedGroups: CustomerGroup[];
  let normalizedNow = now ?? new Date();

  if (typeof rule === "number") {
    normalizedRule = { callNumber: rule, daysOverdue: rule === 1 ? 1 : 0, minIntervalDays: rule === 2 ? 7 : 0 };
    normalizedOptions = { ...normalizedOptions, allowSkip: rule === 2, alreadyCalledPhones: alreadyCalledPhonesLegacy ?? normalizedOptions.alreadyCalledPhones };
  } else {
    normalizedRule = rule;
  }

  if (groups.length && "titles" in groups[0]) {
    normalizedGroups = groups as CustomerGroup[];
  } else {
    const receivables = groups as Receivable[];
    const today = normalizedNow.toISOString().slice(0, 10);
    normalizedGroups = groupCustomers(
      receivables,
      { dueFrom: "1900-01-01", dueTo: "9999-12-31", stage: "any", stores: [] },
      today,
      () => undefined
    );
  }

  return normalizedGroups.map((group) => {
    const verdicts = group.titles.map((title) => ({ title, verdict: titleEligibility(title, normalizedRule, normalizedNow, normalizedOptions.allowSkip) }));
    const eligible = verdicts.filter((item) => item.verdict === true).map((item) => item.title);
    const base = { group, titles: eligible, amount: Math.round(eligible.reduce((sum, title) => sum + title.amount, 0) * 100) / 100, oldestDue: eligible[0]?.due ?? null, daysLate: eligible.length ? Math.max(...eligible.map((title) => title.daysLate)) : group.daysLate };
    if (!eligible.length) {
      const duplicate = verdicts.every((item) => item.verdict === "duplicate");
      return { ...base, phone: null, status: duplicate ? "ignored_duplicate" : "ignored_not_ready", reason: duplicate ? `Já recebeu a ${CALL_LABEL[normalizedRule.callNumber]}` : normalizedRule.callNumber > 1 ? `Aguardando prazo da ${callLabel(normalizedRule.callNumber - 1)} ou atraso mínimo` : "Atraso abaixo do mínimo da régua" } as PlannedDispatch;
    }
    const phone = pickBillingPhone(group.mobile, group.phone, normalizedOptions.isFlagged);
    if (!phone.ok) return { ...base, phone: null, status: "ignored_invalid_phone", reason: `invalid_phone: ${phone.reason}` } as PlannedDispatch;

    const normalizedPhone = phone.phone;

    // Trava anti-duplicidade estrita por telefone canônico + chamada:
    if (normalizedOptions.alreadyCalledPhones?.has(normalizedPhone) || seenPhonesInPlan.has(normalizedPhone)) {
      return {
        ...base,
        phone: normalizedPhone,
        status: "ignored_duplicate",
        reason: "skipped_duplicate_phone_call: já recebeu esta chamada neste número",
      } as PlannedDispatch;
    }

    seenPhonesInPlan.add(normalizedPhone);
    return { ...base, phone: normalizedPhone, status: "eligible", reason: null } as PlannedDispatch;
  });
}

export type PlanSummary = {
  found: number;
  eligible: number;
  invalidPhone: number;
  duplicate: number;
  duplicatePhone: number;
  notReady: number;
  amount: number;
};

export function summarizePlan(plan: PlannedDispatch[]): PlanSummary {
  const count = (status: PlanStatus) => plan.filter((item) => item.status === status).length;
  const duplicatePhone = plan.filter(
    (item) =>
      item.status === "ignored_duplicate" &&
      typeof item.reason === "string" &&
      (item.reason.includes("skipped_duplicate_phone_call") || item.reason.includes("neste número"))
  ).length;

  return {
    found: plan.length,
    eligible: count("eligible"),
    invalidPhone: count("ignored_invalid_phone"),
    duplicate: count("ignored_duplicate"),
    duplicatePhone,
    notReady: count("ignored_not_ready"),
    amount: Math.round(plan.filter((item) => item.status === "eligible").reduce((sum, item) => sum + item.amount, 0) * 100) / 100,
  };
}

/** Chaves da trava (título + chamada): a mesma chamada nunca sai duas vezes para o mesmo título. */
export const lockKeys = (titleIds: string[], callNumber: CallNumber) => titleIds.map((titleId) => ({ titleId, callNumber }));

// ---------------------------------------------------------------- variáveis do modelo

export const TEMPLATE_VARIABLES = [
  { key: "nome", label: "Primeiro nome" },
  { key: "nome_completo", label: "Nome completo" },
  { key: "loja", label: "Loja" },
  { key: "valor", label: "Valor em aberto" },
  { key: "vencimento", label: "Vencimento mais antigo" },
  { key: "dias_atraso", label: "Dias em atraso" },
  { key: "referencia", label: "Referência do título" },
  { key: "parcelas", label: "Qtde. de parcelas" },
] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number]["key"];
const VARIABLE_KEYS = new Set<string>(TEMPLATE_VARIABLES.map((item) => item.key));

export const parseVariables = (value: unknown): TemplateVariable[] =>
  Array.isArray(value) ? value.map(String).filter((key): key is TemplateVariable => VARIABLE_KEYS.has(key)).slice(0, 10) : [];

/** Quantas variáveis ({{1}}, {{2}}...) o corpo do modelo pede. */
export const templateParamCount = (body: string) => Math.max(0, ...[...body.matchAll(/\{\{(\d+)\}\}/g)].map((match) => Number(match[1])));

const titleCase = (value: string) => value.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, space: string, letter: string) => `${space}${letter.toUpperCase()}`).trim();
const brDate = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "-");
export const brMoney = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Valor de cada variável de cobrança para um cliente (prévia ao vivo na tela e envio). */
export function variableValues(item: Pick<PlannedDispatch, "group" | "titles" | "amount" | "oldestDue" | "daysLate">, storeName: string): Record<TemplateVariable, string> {
  const full = titleCase(item.group.name || "Cliente");
  return {
    nome: full.split(" ")[0] || "Cliente",
    nome_completo: full,
    loja: storeName || "Óticas Brasil",
    valor: brMoney(item.amount),
    vencimento: brDate(item.oldestDue),
    dias_atraso: String(item.daysLate),
    referencia: item.titles.map((title) => `${title.number}${title.installment ? `/${title.installment}` : ""}`).join(", ").slice(0, 120) || "-",
    parcelas: String(item.titles.length),
  };
}

/** Valores das variáveis do modelo, na ordem configurada (Meta recusa variável vazia: sempre "-" no mínimo). */
export function templateParams(variables: TemplateVariable[], item: Pick<PlannedDispatch, "group" | "titles" | "amount" | "oldestDue" | "daysLate">, storeName: string) {
  const values = variableValues(item, storeName);
  return variables.map((key) => values[key] || "-");
}

/** Texto do corpo com as variáveis preenchidas (prévia na tela). */
export const fillTemplate = (body: string, params: string[]) => body.replace(/\{\{(\d+)\}\}/g, (_, index: string) => params[Number(index) - 1] ?? `{{${index}}}`);

// ---------------------------------------------------------------- status

export const DISPATCH_STATUS_LABEL: Record<string, string> = {
  pending: "Pendente",
  sending: "Enviando",
  sent: "Enviado",
  delivered: "Entregue",
  read: "Lido",
  failed: "Falha",
  cancelled: "Cancelado",
  ignored_invalid_phone: "Ignorado: número inválido",
  ignored_duplicate: "Ignorado: duplicado",
  ignored_not_ready: "Ignorado: fora da régua",
};

const RANK: Record<string, number> = { pending: 0, sending: 1, sent: 2, delivered: 3, read: 4 };

/** Webhook da Meta: sent → delivered → read (nunca retrocede); failed só antes de entregue. */
export function nextBillingStatus(current: string, event: string): string | null {
  if (event === "failed") return current === "sent" || current === "sending" ? "failed" : null;
  if (!(event in RANK) || !(current in RANK)) return null;
  return RANK[event] > RANK[current] ? event : null;
}

// ---------------------------------------------------------------- paginação (/financeiro/inadimplentes)

export const PAGE_SIZES = [25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

/** page (1..) e pageSize (1..100, padrão 25) vindos do corpo ou da query; lixo vira o padrão. */
export function parsePagination(raw: { page?: unknown; pageSize?: unknown; limit?: unknown }) {
  const page = Math.floor(Number(raw.page));
  const size = Math.floor(Number(raw.pageSize ?? raw.limit));
  return {
    page: Number.isFinite(page) && page >= 1 ? page : 1,
    pageSize: Number.isFinite(size) && size >= 1 ? Math.min(size, MAX_PAGE_SIZE) : DEFAULT_PAGE_SIZE,
  };
}

/** Fatia da lista JÁ filtrada; página além do fim cai na última (nunca devolve página vazia com dados existentes). */
export function paginate<T>(items: T[], request: { page: number; pageSize: number }) {
  const totalCount = items.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / request.pageSize));
  const page = Math.min(Math.max(1, request.page), totalPages);
  const start = (page - 1) * request.pageSize;
  return { items: items.slice(start, start + request.pageSize), page, pageSize: request.pageSize, totalCount, totalPages };
}
