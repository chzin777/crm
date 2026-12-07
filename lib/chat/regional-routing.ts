/**
 * Roteamento por região do WhatsApp (função pura, testada em tests/regional-routing.test.ts).
 *
 * Cascata para decidir se o cliente é do Tocantins (TO), parando no primeiro sinal conclusivo:
 *   1. Cliente recorrente: loja da última compra no VMSet ou loja do cadastro (TO ou outro estado).
 *   2. Lead de anúncio (Click-to-WhatsApp): id do anúncio/campanha ou texto do anúncio/link ligado ao TO.
 *   3. Cadastro: UF, cidade do TO ou CEP 77000-000 a 77999-999 (UF de outro estado encerra como "outro").
 *   4. DDD 63 do telefone (só confirma TO; outro DDD não descarta).
 * Com a triagem por IA ligada, a resposta do cliente ("sou de Palmas", CEP) também conta.
 */

export const REGIONAL_ROUTING_KEY = "chat:regional-routing";
export const TOCANTINS_QUEUE_ID = "queue-vendas-tocantins";
export const TOCANTINS_QUEUE_NAME = "Vendas Tocantins";
export const TOCANTINS_TAG = "Tocantins";

export type RegionalRoutingSettings = {
  /** Liga o roteamento automático de clientes do TO para a fila da região. */
  enabled: boolean;
  /** Triagem por IA: sem sinal no cadastro, a IA pergunta a cidade e a resposta define a fila. Desligada, nada de pergunta extra. */
  botTriage: boolean;
  /** Fila sem ninguém online (ou sem atendentes vinculados): a conversa segue na fila normal com a etiqueta Tocantins. */
  fallbackWhenOffline: boolean;
  queueId: string;
  ddds: string[];
  cepFrom: string;
  cepTo: string;
  /** Ids de anúncio/campanha/conjunto (source_id do Click-to-WhatsApp) que são do TO. */
  adIds: string[];
  /** Palavras no anúncio (título, texto, link) ou na mensagem pronta do anúncio que indicam o TO. */
  adKeywords: string[];
};

export const TOCANTINS_CITIES = [
  "Palmas", "Araguaína", "Gurupi", "Porto Nacional", "Paraíso do Tocantins", "Colinas do Tocantins", "Guaraí", "Tocantinópolis",
  "Miracema do Tocantins", "Dianópolis", "Formoso do Araguaia", "Augustinópolis", "Araguatins", "Dois Irmãos do Tocantins",
  "Pedro Afonso", "Taguatinga do Tocantins", "Lagoa da Confusão", "Xambioá", "Arraias", "Natividade", "Wanderlândia", "Miranorte",
];

export const DEFAULT_REGIONAL_ROUTING: RegionalRoutingSettings = {
  enabled: true,
  botTriage: false,
  fallbackWhenOffline: true,
  queueId: TOCANTINS_QUEUE_ID,
  ddds: ["63"],
  cepFrom: "77000000",
  cepTo: "77999999",
  adIds: [],
  adKeywords: ["Tocantins", ...TOCANTINS_CITIES],
};

const list = (value: unknown, clean: (item: string) => string) =>
  Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string").map(clean).filter(Boolean))].slice(0, 200) : null;
const digitsOnly = (value: string) => value.replace(/\D/g, "");
const cep8 = (value: unknown, fallback: string) => {
  const digits = typeof value === "string" ? digitsOnly(value) : "";
  return digits.length === 8 ? digits : fallback;
};

export function mergeRegionalRouting(stored: unknown): RegionalRoutingSettings {
  const raw = stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Partial<Record<keyof RegionalRoutingSettings, unknown>>) : {};
  const bool = (key: "enabled" | "botTriage" | "fallbackWhenOffline") => (typeof raw[key] === "boolean" ? (raw[key] as boolean) : DEFAULT_REGIONAL_ROUTING[key]);
  return {
    enabled: bool("enabled"),
    botTriage: bool("botTriage"),
    fallbackWhenOffline: bool("fallbackWhenOffline"),
    queueId: typeof raw.queueId === "string" && raw.queueId.trim() ? raw.queueId.trim() : DEFAULT_REGIONAL_ROUTING.queueId,
    ddds: list(raw.ddds, (item) => digitsOnly(item).slice(0, 2))?.filter((item) => item.length === 2) ?? DEFAULT_REGIONAL_ROUTING.ddds,
    cepFrom: cep8(raw.cepFrom, DEFAULT_REGIONAL_ROUTING.cepFrom),
    cepTo: cep8(raw.cepTo, DEFAULT_REGIONAL_ROUTING.cepTo),
    adIds: list(raw.adIds, (item) => item.trim().slice(0, 80)) ?? DEFAULT_REGIONAL_ROUTING.adIds,
    adKeywords: list(raw.adKeywords, (item) => item.trim().slice(0, 60)) ?? DEFAULT_REGIONAL_ROUTING.adKeywords,
  };
}

/** Texto sem acento, minúsculo e com espaços simples (comparação de cidade/palavra). */
export const plainText = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** DDD do telefone brasileiro (com ou sem 55): "5563999990000" → "63". */
export function dddOf(phone: string | null | undefined) {
  let digits = digitsOnly(phone ?? "");
  if (digits.length >= 12 && digits.startsWith("55")) digits = digits.slice(2);
  return digits.length >= 10 ? digits.slice(0, 2) : null;
}

export const cepInRange = (cep: string, settings: Pick<RegionalRoutingSettings, "cepFrom" | "cepTo">) => {
  const digits = digitsOnly(cep);
  return digits.length === 8 && digits >= settings.cepFrom && digits <= settings.cepTo;
};

/** CEP escrito no texto ("77015-000", "cep 77015000"). */
export const cepInText = (text: string) => text.match(/\b(\d{5})-?(\d{3})\b/)?.slice(1, 3).join("") ?? null;

/** Palavra/expressão inteira no texto (sem acento): "Palmas" casa em "sou de palmas", não em "palmasmart". */
export function mentions(text: string, words: string[]) {
  const plain = ` ${plainText(text).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ")} `;
  return words.find((word) => {
    const target = plainText(word).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
    return target.length >= 3 && plain.includes(` ${target} `);
  }) ?? null;
}

const TOCANTINS_CITY_SET = new Set(TOCANTINS_CITIES.map(plainText));
const isTocantinsCity = (city: string | null | undefined) => Boolean(city && TOCANTINS_CITY_SET.has(plainText(city)));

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
};

export type RegionSource = "recorrente" | "anuncio" | "cadastro" | "ddd" | "triagem";
export type RegionDecision = { region: "TO" | "other" | null; source: RegionSource | null; reason: string };

const isTO = (uf: string | null | undefined) => (uf ?? "").trim().toUpperCase() === "TO";
const hasUf = (uf: string | null | undefined) => /^[A-Za-z]{2}$/.test((uf ?? "").trim());

export function decideRegion(signals: RegionSignals, settings: RegionalRoutingSettings): RegionDecision {
  // 1. Cliente recorrente: a loja onde comprou por último manda (comprou em Palmas = atendimento TO).
  for (const [state, label] of [[signals.lastPurchaseStoreState, `última compra na ${signals.lastPurchaseStoreName ?? "loja do TO"}`], [signals.contactStoreState, "loja do cadastro no TO"]] as const) {
    if (isTO(state)) return { region: "TO", source: "recorrente", reason: `Cliente recorrente: ${label}` };
    if (hasUf(state)) return { region: "other", source: "recorrente", reason: `Cliente recorrente de outra região (${state!.trim().toUpperCase()})` };
  }
  // 2. Lead de anúncio: id do anúncio/campanha cadastrado ou texto do anúncio/mensagem pronta citando o TO.
  const ad = signals.referral;
  if (ad && (ad.source_id || ad.headline || ad.body || ad.source_url)) {
    if (ad.source_id && settings.adIds.includes(ad.source_id.trim())) return { region: "TO", source: "anuncio", reason: `Lead do anúncio ${ad.source_id} (anúncio do TO)` };
    const word = mentions([ad.headline, ad.body, ad.source_url?.replace(/[/_.-]+/g, " ")].filter(Boolean).join(" "), settings.adKeywords);
    if (word) return { region: "TO", source: "anuncio", reason: `Lead de anúncio do TO ("${word}")` };
  }
  if (signals.firstMessage && (ad || /an[uú]ncio|vi o seu|vim pelo|instagram|facebook/i.test(signals.firstMessage))) {
    const word = mentions(signals.firstMessage, settings.adKeywords);
    if (word) return { region: "TO", source: "anuncio", reason: `Lead de anúncio do TO (mensagem do anúncio cita "${word}")` };
  }
  // 3. Cadastro: UF, cidade ou CEP.
  if (isTO(signals.contactState)) return { region: "TO", source: "cadastro", reason: "Cadastro com UF TO" };
  if (isTocantinsCity(signals.contactCity)) return { region: "TO", source: "cadastro", reason: `Cadastro em ${signals.contactCity}` };
  if (signals.contactCep && cepInRange(signals.contactCep, settings)) return { region: "TO", source: "cadastro", reason: `CEP do cadastro ${signals.contactCep}` };
  if (hasUf(signals.contactState)) return { region: "other", source: "cadastro", reason: `Cadastro de outra UF (${signals.contactState!.trim().toUpperCase()})` };
  // Triagem: o que o cliente respondeu à pergunta de cidade (ou CEP escrito).
  if (signals.triageText) {
    const cep = cepInText(signals.triageText);
    if (cep && cepInRange(cep, settings)) return { region: "TO", source: "triagem", reason: `Cliente informou CEP ${cep.slice(0, 5)}-${cep.slice(5)}` };
    const word = mentions(signals.triageText, ["Tocantins", ...TOCANTINS_CITIES]);
    if (word) return { region: "TO", source: "triagem", reason: `Cliente informou ser de ${word}` };
  }
  // 4. DDD 63: desempate final (só confirma TO).
  const ddd = dddOf(signals.phone);
  if (ddd && settings.ddds.includes(ddd)) return { region: "TO", source: "ddd", reason: `Telefone com DDD ${ddd}` };
  return { region: null, source: null, reason: "Sem sinal de região" };
}

/**
 * Fila final da conversa do TO. Sem atendente vinculado (ou ninguém online, com o transbordo ligado) a conversa não
 * fica parada numa fila vazia: segue na fila normal, com a etiqueta Tocantins e o motivo para a equipe.
 */
export function regionalTarget(input: { settings: RegionalRoutingSettings; queueActive: boolean; members: number; online: number; fallbackQueueId: string | null }) {
  if (!input.queueActive) return { queueId: input.fallbackQueueId, routed: false, note: "fila Vendas Tocantins inativa" };
  if (input.members === 0) return { queueId: input.fallbackQueueId, routed: false, note: "fila Vendas Tocantins ainda sem atendentes vinculados" };
  if (input.online === 0 && input.settings.fallbackWhenOffline) return { queueId: input.fallbackQueueId, routed: false, note: "ninguém online na fila Vendas Tocantins" };
  return { queueId: input.settings.queueId, routed: true, note: null };
}

/**
 * Transbordo da IA ou do menu numa conversa já marcada como TO: vendas, fila geral ou fila padrão viram a fila do TO;
 * assunto específico (Financeiro, Pós-venda, Laboratório) ou pedido de pessoa pelo nome continua como escolhido.
 */
export function keepsRegionalQueue(target: { name: string | null; source?: string | null }) {
  if (target.source === "staff") return false;
  return !/financeir|pos venda|pos-venda|posvenda|laborat|cobranca|crediario|sac\b|troca|garantia/.test(plainText(target.name ?? ""));
}
