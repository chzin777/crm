/**
 * Página /aniversariantes (puro: servidor, tela e testes): recortes do dia, da semana e do mês, situação de envio
 * de cada contato e os KPIs. As datas usam as mesmas regras de lib/birthday.ts (segmentos e automações).
 */
import { ageOn, matchesBirthday, parseBirthDate, type BirthParts } from "@/lib/birthday";

export const BIRTHDAY_RANGES = ["dia", "semana", "mes"] as const;
export type BirthdayRange = (typeof BIRTHDAY_RANGES)[number];
export const BIRTHDAY_RANGE_LABEL: Record<BirthdayRange, string> = { dia: "do dia", semana: "da semana", mes: "do mês" };

/** Situação para o disparo: só "apto" entra na seleção. */
export const BIRTHDAY_STATUSES = ["apto", "enviado", "bloqueado", "descadastrado", "sem_whatsapp", "sem_telefone"] as const;
export type BirthdayStatus = (typeof BIRTHDAY_STATUSES)[number];
export const BIRTHDAY_STATUS_LABEL: Record<BirthdayStatus, string> = {
  apto: "Apto para envio",
  enviado: "Já parabenizado",
  bloqueado: "Número bloqueado",
  descadastrado: "Pediu para sair",
  sem_whatsapp: "Sem WhatsApp",
  sem_telefone: "Sem telefone",
};
/** Filtro de situação da lista. */
export const BIRTHDAY_STATUS_FILTERS = ["todos", "apto", "enviado", "indisponivel"] as const;
export type BirthdayStatusFilter = (typeof BIRTHDAY_STATUS_FILTERS)[number];

/** Quantos dias um envio de aniversário vale como "já parabenizado" (trava contra mensagem repetida). */
export const BIRTHDAY_COOLDOWN_DAYS = 30;

export type BirthdayContact = {
  id: string;
  name: string;
  phone: string | null;
  store: string | null;
  birthDate: string | null;
  marketingOptOut: boolean;
  invalidWhatsApp: boolean;
};

export type BirthdayRow = {
  id: string;
  nome: string;
  telefone: string;
  /** "25/12" */
  aniversario: string;
  /** Idade que completa neste ano. */
  idade: number | null;
  loja: string;
  status: BirthdayStatus;
  /** Último envio de aniversário (ISO) quando "enviado". */
  enviadoEm: string | null;
  ranges: Record<BirthdayRange, boolean>;
  /** Ordem do calendário (MMDD) para listar do mais próximo. */
  order: number;
};

export type BirthdayKpi = { total: number; aptos: number; enviados: number };

const pad = (value: number) => String(value).padStart(2, "0");

/** Telefone com DDD (10 ou 11 dígitos, com ou sem 55). */
export function hasValidPhone(phone: string | null | undefined) {
  const digits = (phone ?? "").replace(/\D/g, "");
  const local = digits.length >= 12 && digits.startsWith("55") ? digits.slice(2) : digits;
  return local.length === 10 || local.length === 11;
}

export function birthdayStatus(input: { phone: string | null; marketingOptOut: boolean; invalidWhatsApp: boolean; blocked: boolean; sentAt: string | null }): BirthdayStatus {
  if (!hasValidPhone(input.phone)) return "sem_telefone";
  if (input.blocked) return "bloqueado";
  if (input.marketingOptOut) return "descadastrado";
  if (input.invalidWhatsApp) return "sem_whatsapp";
  if (input.sentAt) return "enviado";
  return "apto";
}

/** Linha da lista, ou null quando o contato não faz aniversário na semana nem no mês de `today`. */
export function toBirthdayRow(contact: BirthdayContact, today: BirthParts, extra: { blocked: boolean; sentAt: string | null }): BirthdayRow | null {
  const birth = parseBirthDate(contact.birthDate);
  if (!birth) return null;
  const ranges = {
    dia: matchesBirthday(contact.birthDate, "today", today),
    semana: matchesBirthday(contact.birthDate, "this_week", today),
    mes: matchesBirthday(contact.birthDate, "this_month", today),
  };
  if (!ranges.semana && !ranges.mes) return null;
  // Idade que completa no aniversário deste ano (mesmo que já tenha passado).
  const age = ageOn(birth, { year: today.year, month: 12, day: 31 });
  return {
    id: contact.id,
    nome: contact.name,
    telefone: contact.phone ?? "",
    aniversario: `${pad(birth.day)}/${pad(birth.month)}`,
    idade: age >= 0 && age <= 130 ? age : null,
    loja: contact.store?.trim() ?? "",
    status: birthdayStatus({ phone: contact.phone, marketingOptOut: contact.marketingOptOut, invalidWhatsApp: contact.invalidWhatsApp, blocked: extra.blocked, sentAt: extra.sentAt }),
    enviadoEm: extra.sentAt,
    ranges,
    order: birth.month * 100 + birth.day,
  };
}

export function birthdayKpis(rows: BirthdayRow[]): Record<BirthdayRange, BirthdayKpi> {
  const kpi = (range: BirthdayRange): BirthdayKpi => {
    const list = rows.filter((row) => row.ranges[range]);
    return { total: list.length, aptos: list.filter((row) => row.status === "apto").length, enviados: list.filter((row) => row.status === "enviado").length };
  };
  return { dia: kpi("dia"), semana: kpi("semana"), mes: kpi("mes") };
}

const plain = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Recorte + busca (nome ou telefone) + loja + situação, em ordem de calendário e nome. */
export function filterBirthdays(rows: BirthdayRow[], input: { range: BirthdayRange; search?: string; store?: string; status?: BirthdayStatusFilter }) {
  const term = plain(input.search?.trim() ?? "");
  const digits = term.replace(/\D/g, "");
  return rows
    .filter((row) => row.ranges[input.range])
    .filter((row) => !input.store || row.loja === input.store)
    .filter((row) => {
      const status = input.status ?? "todos";
      if (status === "todos") return true;
      if (status === "indisponivel") return row.status !== "apto" && row.status !== "enviado";
      return row.status === status;
    })
    .filter((row) => !term || plain(row.nome).includes(term) || (digits.length >= 4 && row.telefone.replace(/\D/g, "").includes(digits)))
    .sort((a, b) => a.order - b.order || a.nome.localeCompare(b.nome, "pt-BR"));
}

/** Nome do envio em /campanhas: "Aniversariantes do dia · 01/12". */
export const birthdayDispatchName = (range: BirthdayRange, today: BirthParts) => `Aniversariantes ${BIRTHDAY_RANGE_LABEL[range]} · ${pad(today.day)}/${pad(today.month)}`;
export const BIRTHDAY_DISPATCH_PREFIX = "Aniversariantes";
