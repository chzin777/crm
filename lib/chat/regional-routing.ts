/**
 * Roteamento por região do WhatsApp (função pura, testada em tests/regional-routing.test.ts).
 *
 * Nenhuma região, fila ou atendente fica no código: as regras são parâmetros do passo "Rotear por região" das
 * automações (/automacoes): UFs, cidades, DDDs, faixas de CEP, canais do WhatsApp (phone_number_id), campanhas/etiquetas,
 * anúncios, fila de destino, fila de fallback, etiqueta, triagem pela IA e quais sinais valem. O roteamento sempre
 * aponta para uma fila; quem atende é quem está vinculado a ela em /filas. Cascata, parando no primeiro sinal conclusivo:
 *   0. Canal: a mensagem chegou por um número de WhatsApp (phone_number_id) da região.
 *   1. Cliente recorrente: loja da última compra no VMSet ou loja do cadastro (da região ou de outro estado).
 *   2. Campanha: a conversa tem etiqueta da região ou veio de campanha cujo nome começa com o prefixo da região.
 *   3. Lead de anúncio (Click-to-WhatsApp): id do anúncio ou texto do anúncio/link/mensagem pronta citando a região.
 *   4. Cadastro: UF, cidade da região ou CEP numa faixa (UF de outro estado encerra como "fora").
 *   5. DDD (só confirma a região; outro DDD não descarta).
 * Com a triagem pela IA ligada, a resposta do cliente (cidade ou CEP) também conta.
 */

import type { Prisma } from "@/generated/prisma/client";

/** Configuração antiga (v2.1.0, tela /filas): vira o fluxo padrão "Roteamento por região: Tocantins". */
export const REGIONAL_ROUTING_KEY = "chat:regional-routing";
/** Só para criar uma vez a fila e o fluxo padrão (semente editável); nenhuma regra depende destes valores. */
export const TOCANTINS_QUEUE_ID = "queue-vendas-tocantins";
export const TOCANTINS_QUEUE_NAME = "Vendas Tocantins";

export const TOCANTINS_CITIES = [
  "Palmas", "Araguaína", "Gurupi", "Porto Nacional", "Paraíso do Tocantins", "Colinas do Tocantins", "Guaraí", "Tocantinópolis",
  "Miracema do Tocantins", "Dianópolis", "Formoso do Araguaia", "Augustinópolis", "Araguatins", "Dois Irmãos do Tocantins",
  "Pedro Afonso", "Taguatinga do Tocantins", "Lagoa da Confusão", "Xambioá", "Arraias", "Natividade", "Wanderlândia", "Miranorte",
];

export const DEFAULT_AD_MARKERS = ["anúncio", "anuncio", "vi o seu", "vi a sua", "vim pelo", "vim pela", "instagram", "facebook", "promoção"];
export const DEFAULT_KEEP_QUEUES = ["Financeiro", "Pós-venda", "Laboratório", "Cobrança", "Crediário", "SAC", "Troca", "Garantia"];
export const DEFAULT_TRIAGE_PROMPT = "TRIAGEM DE REGIÃO: ainda não sabemos de qual cidade o cliente fala. Se ele ainda não disse, pergunte de forma natural e curta em qual cidade ele está (uma vez só, junto da sua resposta), para direcioná-lo à equipe da região. Não pergunte de novo se ele já respondeu.";

/** Regras de uma região: os campos do passo "Rotear por região". */
export type RegionRule = {
  /** Nome da região nas notas ("Tocantins"). */
  name: string;
  /** UFs atendidas (cadastro do cliente e lojas): ["TO"]. */
  ufs: string[];
  /** Primeira UF (compatibilidade e resumo). */
  uf: string;
  /** Etiqueta aplicada na conversa da região (também marca a conversa para o transbordo da IA/menu). */
  tag: string;
  queueId: string;
  cities: string[];
  ddds: string[];
  /** Faixas de CEP "77000000-77999999". */
  cepRanges: string[];
  /** Primeira faixa (configuração antiga: CEP inicial/final). */
  cepFrom: string;
  cepTo: string;
  /** Números de WhatsApp da região (phone_number_id da Meta): mensagem que chega por eles é da região. */
  channelIds: string[];
  /** Etiquetas da conversa ou prefixos do nome da campanha que indicam a região ("TO -", "Palmas"). */
  campaignTags: string[];
  /** Fila usada quando a da região não pode atender (inativa, sem atendentes ou ninguém online com o fallback ligado). Vazio = fila atual/normal. */
  fallbackQueueId: string;
  /** Ids de anúncio (source_id do Click-to-WhatsApp) da região. */
  adIds: string[];
  /** Palavras no anúncio (título, texto, link) ou na mensagem pronta que indicam a região; vazio = nome + cidades. */
  adKeywords: string[];
  /** Expressões que indicam que a primeira mensagem veio de anúncio ("vi o anúncio", "instagram"). */
  adMarkers: string[];
  useRecurring: boolean;
  useAds: boolean;
  useRegistration: boolean;
  useDdd: boolean;
  /** Sem atendente Online na fila: a conversa segue na fila normal com a etiqueta. */
  fallbackWhenOffline: boolean;
  /** Transbordo da IA/menu de conversa da região troca a fila escolhida pela da região. */
  handoffOverride: boolean;
  /** Filas (nome contém) que o transbordo mantém: assunto específico não vai para a fila da região. */
  keepQueues: string[];
  /** Triagem pela IA: sem sinal, a IA pergunta a cidade e a resposta decide. Desligada, nenhuma pergunta extra. */
  botTriage: boolean;
  triagePrompt: string;
};

/** Valores do passo novo (sem região escolhida ainda). */
export const REGION_RULE_DEFAULTS: RegionRule = {
  name: "", ufs: [], uf: "", tag: "", queueId: "", cities: [], ddds: [], cepRanges: [], cepFrom: "", cepTo: "", channelIds: [], campaignTags: [], fallbackQueueId: "", adIds: [], adKeywords: [],
  adMarkers: DEFAULT_AD_MARKERS, useRecurring: true, useAds: true, useRegistration: true, useDdd: true,
  // Desligado: cliente da região espera na fila da região mesmo sem ninguém online (nunca vaza para outra equipe).
  fallbackWhenOffline: false, handoffOverride: true, keepQueues: DEFAULT_KEEP_QUEUES, botTriage: false, triagePrompt: DEFAULT_TRIAGE_PROMPT,
};

/** Região Tocantins pronta (fluxo padrão). */
export const TOCANTINS_RULE: RegionRule = {
  ...REGION_RULE_DEFAULTS,
  name: "Tocantins", ufs: ["TO"], uf: "TO", tag: "Tocantins", queueId: TOCANTINS_QUEUE_ID, cities: TOCANTINS_CITIES, ddds: ["63"],
  cepRanges: ["77000000-77999999"], cepFrom: "77000000", cepTo: "77999999", adKeywords: ["Tocantins", ...TOCANTINS_CITIES],
};

const digitsOnly = (value: string) => value.replace(/\D/g, "");
const strings = (value: unknown, clean: (item: string) => string, fallback: string[]) => {
  const items = typeof value === "string" ? value.split(/[\n,;]+/) : value;
  return Array.isArray(items) ? [...new Set(items.filter((item): item is string => typeof item === "string").map(clean).filter(Boolean))].slice(0, 300) : fallback;
};
const cep8 = (value: unknown, fallback: string) => {
  const digits = typeof value === "string" ? digitsOnly(value) : "";
  return digits.length === 8 ? digits : typeof value === "string" && !value.trim() ? "" : fallback;
};

/** Regras a partir da configuração do passo (ou da configuração antiga), com valores seguros no que faltar. */
export function readRegionRule(stored: unknown, defaults: RegionRule = REGION_RULE_DEFAULTS): RegionRule {
  const raw = stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  const text = (key: keyof RegionRule, max: number) => (typeof raw[key] === "string" ? (raw[key] as string).trim().slice(0, max) : (defaults[key] as string));
  const bool = (key: keyof RegionRule) => (typeof raw[key] === "boolean" ? (raw[key] as boolean) : (defaults[key] as boolean));
  const name = text("name", 60);
  const legacyUf = text("uf", 2).toUpperCase();
  const ufs = raw.ufs !== undefined
    ? strings(raw.ufs, (item) => item.trim().toUpperCase(), []).filter((item) => /^[A-Z]{2}$/.test(item))
    : raw.uf !== undefined ? (/^[A-Z]{2}$/.test(legacyUf) ? [legacyUf] : []) : defaults.ufs;
  const cepFrom = cep8(raw.cepFrom, defaults.cepFrom);
  const cepTo = cep8(raw.cepTo, defaults.cepTo);
  const cepRanges = raw.cepRanges !== undefined
    ? strings(raw.cepRanges, (item) => cepRangeOf(item) ?? "", [])
    : raw.cepFrom !== undefined || raw.cepTo !== undefined ? (cepFrom && cepTo && cepFrom <= cepTo ? [`${cepFrom}-${cepTo}`] : []) : defaults.cepRanges;
  const [firstFrom, firstTo] = cepRanges[0]?.split("-") ?? [cepFrom, cepTo];
  return {
    name,
    ufs,
    uf: ufs[0] ?? "",
    tag: text("tag", 60) || name,
    queueId: text("queueId", 80),
    cities: strings(raw.cities, (item) => item.trim().slice(0, 60), defaults.cities),
    ddds: strings(raw.ddds, (item) => digitsOnly(item).slice(0, 2), defaults.ddds).filter((item) => item.length === 2),
    cepRanges,
    cepFrom: raw.cepRanges !== undefined ? firstFrom ?? "" : cepFrom,
    cepTo: raw.cepRanges !== undefined ? firstTo ?? "" : cepTo,
    channelIds: strings(raw.channelIds, (item) => digitsOnly(item).slice(0, 30), defaults.channelIds),
    campaignTags: strings(raw.campaignTags, (item) => item.trim().slice(0, 60), defaults.campaignTags),
    fallbackQueueId: text("fallbackQueueId", 80),
    adIds: strings(raw.adIds, (item) => item.trim().slice(0, 80), defaults.adIds),
    adKeywords: strings(raw.adKeywords, (item) => item.trim().slice(0, 60), defaults.adKeywords),
    adMarkers: strings(raw.adMarkers, (item) => item.trim().slice(0, 60), defaults.adMarkers),
    useRecurring: bool("useRecurring"),
    useAds: bool("useAds"),
    useRegistration: bool("useRegistration"),
    useDdd: bool("useDdd"),
    fallbackWhenOffline: bool("fallbackWhenOffline"),
    handoffOverride: bool("handoffOverride"),
    keepQueues: strings(raw.keepQueues, (item) => item.trim().slice(0, 60), defaults.keepQueues),
    botTriage: bool("botTriage"),
    triagePrompt: text("triagePrompt", 1000) || DEFAULT_TRIAGE_PROMPT,
  };
}

/** Problemas que impedem ativar o passo. */
export function regionRuleProblems(rule: RegionRule): string[] {
  const problems: string[] = [];
  if (!rule.name) problems.push("Rotear por região: informe o nome da região.");
  if (!rule.ufs.length && !rule.cities.length && !rule.ddds.length && !rule.channelIds.length && !rule.campaignTags.length) problems.push("Rotear por região: informe as UFs, as cidades, os DDDs, os canais ou as campanhas da região.");
  if (rule.fallbackQueueId && rule.fallbackQueueId === rule.queueId) problems.push("Rotear por região: a fila de fallback precisa ser diferente da fila da região.");
  if (!rule.queueId) problems.push("Rotear por região: escolha a fila da região.");
  if ((rule.cepFrom || rule.cepTo) && !(rule.cepFrom && rule.cepTo && rule.cepFrom <= rule.cepTo)) problems.push("Rotear por região: a faixa de CEP precisa de início e fim (8 dígitos, início menor ou igual ao fim).");
  return problems;
}

/** Texto sem acento, minúsculo e com espaços simples (comparação de cidade/palavra). */
export const plainText = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** DDD do telefone brasileiro (com ou sem 55): "5563999990000" → "63". */
export function dddOf(phone: string | null | undefined) {
  let digits = digitsOnly(phone ?? "");
  if (digits.length >= 12 && digits.startsWith("55")) digits = digits.slice(2);
  return digits.length >= 10 ? digits.slice(0, 2) : null;
}

/** Faixa "77000-000 a 77999-999", "77000000-77999999" ou "77000000 77999999" → "77000000-77999999" (início ≤ fim). */
export function cepRangeOf(value: string): string | null {
  const parts = value.match(/\d{5}-?\d{3}/g)?.map(digitsOnly) ?? [];
  if (parts.length !== 2 || parts[0] > parts[1]) return null;
  return `${parts[0]}-${parts[1]}`;
}

export const cepInRange = (cep: string, rule: Pick<RegionRule, "cepRanges">) => {
  const digits = digitsOnly(cep);
  return digits.length === 8 && rule.cepRanges.some((range) => {
    const [from, to] = range.split("-");
    return Boolean(from && to) && digits >= from && digits <= to;
  });
};

/** CEP escrito no texto ("77015-000", "cep 77015000"). */
export const cepInText = (text: string) => text.match(/\b(\d{5})-?(\d{3})\b/)?.slice(1, 3).join("") ?? null;

const words = (value: string) => plainText(value).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

/** Palavra/expressão inteira no texto (sem acento): "Palmas" casa em "sou de palmas", não em "palmasmart". */
export function mentions(text: string, list: string[]) {
  const plain = ` ${words(text)} `;
  return list.find((word) => {
    const target = words(word);
    return target.length >= 3 && plain.includes(` ${target} `);
  }) ?? null;
}

/** Anúncio do Click-to-WhatsApp que trouxe o cliente (campo referral da Meta). */
export type AdReferral = { source_id?: string; source_type?: string; source_url?: string; headline?: string; body?: string; ctwa_clid?: string };

export type RegionSignals = {
  /** UF da loja da última compra no VMSet (cliente recorrente). */
  lastPurchaseStoreState?: string | null;
  lastPurchaseStoreName?: string | null;
  /** UF da loja do cadastro do contato. */
  contactStoreState?: string | null;
  contactState?: string | null;
  contactCity?: string | null;
  contactCep?: string | null;
  phone?: string | null;
  referral?: AdReferral | null;
  /** Primeira mensagem do cliente (texto pronto do anúncio, ex.: "Vi o anúncio de Palmas"). */
  firstMessage?: string | null;
  /** Resposta à triagem da IA (só com a triagem ligada). */
  triageText?: string | null;
  /** Número de WhatsApp (phone_number_id) que recebeu a mensagem. */
  channelId?: string | null;
  /** Nome da campanha que o cliente respondeu e etiquetas da conversa. */
  campaignName?: string | null;
  conversationTags?: string[];
};

export type RegionSource = "canal" | "recorrente" | "campanha" | "anuncio" | "cadastro" | "ddd" | "triagem";
/** in = cliente da região; out = de outra região (sinal conclusivo); null = sem sinal. */
export type RegionDecision = { region: "in" | "out" | null; source: RegionSource | null; reason: string };

const ufOf = (uf: string | null | undefined) => (uf ?? "").trim().toUpperCase().match(/^[A-Z]{2}$/)?.[0] ?? null;

export function decideRegion(signals: RegionSignals, rule: RegionRule): RegionDecision {
  const inRegion = (uf: string | null) => Boolean(uf && rule.ufs.includes(uf));
  const hasUfs = rule.ufs.length > 0;
  const keywords = rule.adKeywords.length ? rule.adKeywords : [rule.name, ...rule.cities].filter(Boolean);
  // 0. Canal: número de WhatsApp da região.
  const channel = digitsOnly(signals.channelId ?? "");
  if (channel && rule.channelIds.includes(channel)) return { region: "in", source: "canal", reason: `Mensagem pelo número de WhatsApp da região (${channel})` };
  // 1. DDD da região manda: todo telefone com o DDD vai para a região, mesmo com compra ou cadastro em outra UF.
  const ddd = rule.useDdd ? dddOf(signals.phone) : null;
  if (ddd && rule.ddds.includes(ddd)) return { region: "in", source: "ddd", reason: `Telefone com DDD ${ddd}` };
  // 1. Cliente recorrente: a loja onde comprou por último manda.
  if (rule.useRecurring) {
    for (const [state, label] of [[signals.lastPurchaseStoreState, `última compra na ${signals.lastPurchaseStoreName ?? "loja da região"}`], [signals.contactStoreState, "loja do cadastro na região"]] as const) {
      const uf = ufOf(state);
      if (inRegion(uf)) return { region: "in", source: "recorrente", reason: `Cliente recorrente: ${label}` };
      if (uf && hasUfs) return { region: "out", source: "recorrente", reason: `Cliente recorrente de outra região (${uf})` };
    }
  }
  // 2. Campanha: etiqueta da conversa ou nome da campanha respondida começando com o prefixo da região.
  if (rule.campaignTags.length) {
    const tags = (signals.conversationTags ?? []).map(plainText);
    const campaign = plainText(signals.campaignName ?? "");
    const match = rule.campaignTags.find((item) => {
      const target = plainText(item);
      return target.length >= 2 && (tags.includes(target) || (campaign && campaign.startsWith(target)));
    });
    if (match) return { region: "in", source: "campanha", reason: signals.campaignName && plainText(signals.campaignName).startsWith(plainText(match)) ? `Respondeu à campanha "${signals.campaignName}"` : `Conversa com a etiqueta "${match}"` };
  }
  // 2. Lead de anúncio: id do anúncio cadastrado ou texto do anúncio/mensagem pronta citando a região.
  if (rule.useAds) {
    const ad = signals.referral;
    if (ad && (ad.source_id || ad.headline || ad.body || ad.source_url)) {
      if (ad.source_id && rule.adIds.includes(ad.source_id.trim())) return { region: "in", source: "anuncio", reason: `Lead do anúncio ${ad.source_id} (anúncio da região)` };
      const word = mentions([ad.headline, ad.body, ad.source_url?.replace(/[/_.-]+/g, " ")].filter(Boolean).join(" "), keywords);
      if (word) return { region: "in", source: "anuncio", reason: `Lead de anúncio da região ("${word}")` };
    }
    if (signals.firstMessage && (ad || mentions(signals.firstMessage, rule.adMarkers))) {
      const word = mentions(signals.firstMessage, keywords);
      if (word) return { region: "in", source: "anuncio", reason: `Lead de anúncio da região (mensagem do anúncio cita "${word}")` };
    }
  }
  // 3. Cadastro: UF, cidade ou CEP.
  if (rule.useRegistration) {
    const uf = ufOf(signals.contactState);
    const city = signals.contactCity ? plainText(signals.contactCity) : "";
    if (inRegion(uf)) return { region: "in", source: "cadastro", reason: `Cadastro com UF ${uf}` };
    if (city && rule.cities.some((item) => plainText(item) === city)) return { region: "in", source: "cadastro", reason: `Cadastro em ${signals.contactCity}` };
    if (signals.contactCep && cepInRange(signals.contactCep, rule)) return { region: "in", source: "cadastro", reason: `CEP do cadastro ${signals.contactCep}` };
    if (uf && hasUfs) return { region: "out", source: "cadastro", reason: `Cadastro de outra UF (${uf})` };
  }
  // Triagem: o que o cliente respondeu à pergunta de cidade (ou CEP escrito).
  if (signals.triageText) {
    const cep = cepInText(signals.triageText);
    if (cep && cepInRange(cep, rule)) return { region: "in", source: "triagem", reason: `Cliente informou CEP ${cep.slice(0, 5)}-${cep.slice(5)}` };
    const word = mentions(signals.triageText, [rule.name, ...rule.cities].filter(Boolean));
    if (word) return { region: "in", source: "triagem", reason: `Cliente informou ser de ${word}` };
  }
  return { region: null, source: null, reason: "Sem sinal de região" };
}

/**
 * Fila final da conversa da região. Sem atendente vinculado (ou ninguém online, com o transbordo ligado) a conversa
 * não fica parada numa fila vazia: segue na fila normal, com a etiqueta da região e o motivo para a equipe.
 */
export function regionalTarget(input: { rule: Pick<RegionRule, "queueId" | "fallbackWhenOffline"> & Partial<Pick<RegionRule, "fallbackQueueId">>; queueName?: string | null; queueActive: boolean; members: number; online: number; fallbackQueueId: string | null }) {
  const name = input.queueName ?? "da região";
  // Fila de fallback do passo (quando escolhida) vale antes da fila atual/normal.
  input = { ...input, fallbackQueueId: input.rule.fallbackQueueId || input.fallbackQueueId };
  if (!input.queueActive) return { queueId: input.fallbackQueueId, routed: false, note: `fila ${name} inativa` };
  if (input.members === 0) return { queueId: input.fallbackQueueId, routed: false, note: `fila ${name} ainda sem atendentes vinculados` };
  if (input.online === 0 && input.rule.fallbackWhenOffline) return { queueId: input.fallbackQueueId, routed: false, note: `ninguém online na fila ${name}` };
  return { queueId: input.rule.queueId, routed: true, note: null };
}

/**
 * Transbordo da IA ou do menu numa conversa já marcada com a região: a fila escolhida vira a da região, menos as
 * filas de assunto específico (parâmetro do passo) e o pedido de pessoa pelo nome.
 */
export function keepsRegionalQueue(target: { name: string | null; source?: string | null }, keepQueues: string[] = DEFAULT_KEEP_QUEUES) {
  if (target.source === "staff") return false;
  const name = words(target.name ?? "");
  return !keepQueues.some((keep) => {
    const word = words(keep);
    return word.length >= 2 && ` ${name} `.includes(` ${word}`);
  });
}

/**
 * Isolamento no /chat (visão e alertas). Admin vê tudo. Sem "Ver todas as conversas" (vendedor), vê só as conversas
 * atribuídas a ele e as das filas dele ainda sem atendente: nunca as de outro vendedor (team: false). Quem é da fila
 * de uma região e tem "Ver todas as conversas" vê as próprias filas inteiras (team: true). Os demais com
 * "Ver todas as conversas" veem tudo, menos as filas regionais das quais não fazem parte.
 */
export type ChatScopeRule = { mode: "all" } | { mode: "own"; team: boolean } | { mode: "except"; blockedQueueIds: string[] };

export function chatScopeRule(actor: { isAdmin: boolean; viewAll: boolean; queueIds: string[] }, regionalQueueIds: string[]): ChatScopeRule {
  if (actor.isAdmin) return { mode: "all" };
  if (!actor.viewAll) return { mode: "own", team: false };
  if (regionalQueueIds.some((id) => actor.queueIds.includes(id))) return { mode: "own", team: true };
  const blockedQueueIds = [...new Set(regionalQueueIds)].filter((id) => !actor.queueIds.includes(id));
  return blockedQueueIds.length ? { mode: "except", blockedQueueIds } : { mode: "all" };
}

/** A conversa (fila + atendente) está dentro da visão da regra. */
export function scopeAllows(rule: ChatScopeRule, actor: { id: string; queueIds: string[] }, conversation: { queueId: string | null; assigneeId: string | null }) {
  if (rule.mode === "all" || conversation.assigneeId === actor.id) return true;
  if (rule.mode === "own") return Boolean(conversation.queueId && actor.queueIds.includes(conversation.queueId) && (rule.team || !conversation.assigneeId));
  return !conversation.queueId || !rule.blockedQueueIds.includes(conversation.queueId);
}

/**
 * Fila não regional que substitui uma fila regional escolhida para cliente de fora da região: a de nome contido no
 * nome escolhido ("Vendas Tocantins" → "Vendas"), senão a primeira ativa.
 */
export function nonRegionalQueue<T extends { id: string; name: string }>(queues: T[], regionalQueueIds: string[], chosenName: string | null): T | null {
  const options = queues.filter((queue) => !regionalQueueIds.includes(queue.id));
  const chosen = ` ${words(chosenName ?? "")} `;
  return options.find((queue) => words(queue.name).length >= 3 && chosen.includes(` ${words(queue.name)} `)) ?? options[0] ?? null;
}

/** De onde sai a UF de uma conversa no filtro de Estado do /chat. */
export type RegionFilterSources = { uf: string; storeCodes: string[]; ddds: string[]; tags: string[] };

/**
 * Filtro de Loja (código do VMSet no cadastro) e de Estado: etiqueta da região dada pelo roteamento, UF do cadastro
 * ou, sem UF no cadastro, a loja do cadastro e por fim o DDD do telefone. Devolve condições de Prisma (objeto puro).
 */
export function regionFilterWhere(storeCode: string | null, sources: RegionFilterSources | null): Prisma.ChatConversationWhereInput[] {
  const where: Prisma.ChatConversationWhereInput[] = [];
  if (storeCode) where.push({ contact: { store: storeCode } });
  if (sources) {
    const noState: Prisma.ContactWhereInput = { OR: [{ state: null }, { state: "" }] };
    where.push({
      OR: [
        ...(sources.tags.length ? [{ tags: { hasSome: sources.tags } }] : []),
        { contact: { state: { equals: sources.uf, mode: "insensitive" as const } } },
        ...(sources.storeCodes.length ? [{ contact: { AND: [noState, { store: { in: sources.storeCodes } }] } }] : []),
        ...(sources.ddds.length
          ? [{ AND: [{ contact: { AND: [noState, { OR: [{ store: null }, { store: "" }] }] } }, { OR: sources.ddds.map((ddd) => ({ phone: { startsWith: `55${ddd}` } })) }] }]
          : []),
      ],
    });
  }
  return where;
}
