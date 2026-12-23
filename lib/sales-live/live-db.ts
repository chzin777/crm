import "server-only";
import { prisma } from "@/lib/prisma";
import { cached } from "@/lib/cache";
import { addDays, brDay } from "@/lib/br-time";
import { storeErpCode, storeFriendlyLabel, titlePlace } from "@/lib/stores";
import { getMetaPricing } from "@/lib/meta-pricing";
import { CLOSED_TAG, buildOrders, changedOrders, isCrmOrder, dayKpis, parseReturns, phoneKey, type LiveEvent, type LiveOrder, type LiveSnapshot, type SaleItem } from "@/lib/sales-live/feed";
import { CRM_WINDOW_DAYS, crmContactOrders, type CrmContact } from "@/lib/sales-live/crm-contact";
import { orderCampaign, type CampaignTouch } from "@/lib/sales-live/campaign";

/**
 * Poller único das vendas do dia (uma consulta à API do VMSet a cada ciclo, não importa quantos celulares estejam
 * abertos): o retrato fica em memória e cada mudança vai para todos os navegadores pelo canal SSE. Sem ninguém olhando
 * (nenhum canal aberto e nenhuma consulta há 1 min), o poller para sozinho.
 */

const API_URL = () => (process.env.VMSET_STOCK_URL?.trim() || "http://host.docker.internal:9005").replace(/\/$/, "");
const API_TOKEN = () => process.env.VMSET_STOCK_TOKEN?.trim() ?? "";
export const POLL_MS = 12_000;
const IDLE_MS = 60_000;

export type { LiveEvent };

type State = {
  snapshot: LiveSnapshot | null;
  items: SaleItem[];
  crmKeys: Set<string>;
  crmConversations: Map<string, string>;
  /** Pedido (loja-número) → nome da campanha que levou à compra. */
  campaigns: Map<string, string>;
  resolved: Set<string>;
  listeners: Set<(event: LiveEvent) => void>;
  timer: ReturnType<typeof setInterval> | null;
  lastDemand: number;
  running: Promise<void> | null;
  error: string | null;
  labels: { at: number; map: Map<string, string> };
};

const globalState = globalThis as unknown as { __salesLive?: State };
const state: State = (globalState.__salesLive ??= { snapshot: null, items: [], crmKeys: new Set(), crmConversations: new Map(), campaigns: new Map(), resolved: new Set(), listeners: new Set(), timer: null, lastDemand: 0, running: null, error: null, labels: { at: 0, map: new Map() } });
state.crmConversations ??= new Map();
state.campaigns ??= new Map();

type StoreRow = { number: number; name: string; neighborhoods: string[]; city: string | null; address: string | null; state: string | null; active: boolean };
const STORE_TTL_MS = 10 * 60_000;
const storeCache = ((globalState as { __salesLiveStores?: { at: number; rows: StoreRow[] } }).__salesLiveStores ??= { at: 0, rows: [] });

/** Cadastro de lojas (nome, bairro e cidade) para o rótulo da unidade; relido a cada 10 min. */
async function storeRows(): Promise<StoreRow[]> {
  if (storeCache.rows.length && Date.now() - storeCache.at < STORE_TTL_MS) return storeCache.rows;
  const rows = await prisma.store.findMany({ select: { number: true, name: true, neighborhoods: true, city: true, address: true, state: true, active: true } }).catch((error) => {
    console.error("[vendas-ao-vivo] cadastro de lojas:", error);
    return null;
  });
  if (rows) Object.assign(storeCache, { at: Date.now(), rows });
  return storeCache.rows;
}

/**
 * Rótulo da loja do VMSet com o lugar da unidade ("Loja 18 · Setor Bueno"); sem cadastro, só o código. Loja inativa
 * no cadastro (/lojas) leva "(Encerrada)": o histórico de vendas dela continua aparecendo.
 */
const labelerFor = (rows: StoreRow[]) => {
  const memo = new Map<string, string>();
  const closed = closedCodes(rows);
  return (store: string) => {
    let label = memo.get(store);
    if (label === undefined) {
      label = storeFriendlyLabel(rows, store);
      if (closed.has(store.replace(/^0+(?=\d)/, "")) && !label.includes(CLOSED_TAG)) label = `${label} ${CLOSED_TAG}`;
      memo.set(store, label);
    }
    return label;
  };
};

/** Rótulo das lojas do VMSet igual ao de /vendas/ao-vivo ("Loja 18 · Setor Bueno"), para outras telas (ex.: /inteligencia). */
export async function storeLabeler(): Promise<(store: string) => string> {
  return labelerFor(await storeRows());
}

/** Códigos do VMSet ("5", "302") das lojas encerradas: todos os cadastros daquele "LJ <n>" estão inativos em /lojas. */
export async function closedStoreCodes(): Promise<Set<string>> {
  return closedCodes(await storeRows());
}

/** Códigos do VMSet ("LJ 129") cujos cadastros estão todos inativos. */
function closedCodes(rows: StoreRow[]) {
  const status = new Map<string, boolean>();
  for (const row of rows) {
    const code = storeErpCode(row.name);
    if (code) status.set(code, (status.get(code) ?? false) || row.active);
  }
  return new Set([...status].filter(([, active]) => !active).map(([code]) => code));
}

/** Texto de busca da loja: nome no cadastro, endereço, bairros e cidade (ex.: "GYN SHOPPING", "Flamboyant"). */
const storeSearchText = (rows: StoreRow[], store: string) => {
  const code = store.replace(/^0+(?=\d)/, "");
  const row = rows.find((item) => storeErpCode(item.name) === code);
  return row ? [row.name, row.address, ...row.neighborhoods, row.city].filter(Boolean).join(" ") : "";
};

/**
 * Pedidos de clientes atendidos pelo CRM / WhatsApp nos 30 dias até a venda (telefone DDD+8 dígitos ou CPF) e pedidos
 * atribuídos a campanha de WhatsApp (contam como WhatsApp / CRM ao montar os pedidos).
 */
async function resolveCrmOrders(items: SaleItem[], drafts: LiveOrder[]) {
  const pending = drafts.filter((order) => !state.resolved.has(order.key));
  if (!pending.length) return;
  const [matched, campaigns] = await Promise.all([matchCrmOrders(items, pending), matchCampaignOrders(items, pending)]);
  for (const [key, conversation] of matched) {
    state.crmKeys.add(key);
    if (conversation) state.crmConversations.set(key, conversation);
  }
  for (const [key, name] of campaigns) state.campaigns.set(key, name);
  for (const order of pending) state.resolved.add(order.key);
}

/** Telefones (DDD+8 dígitos) e CPFs do cliente de cada pedido pendente. */
function orderIdentities(items: SaleItem[], pending: Set<string>) {
  const byOrder = new Map<string, { phones: Set<string>; cpfs: Set<string> }>();
  for (const item of items) {
    const key = `${item.store}-${item.order}`;
    if (!pending.has(key)) continue;
    const entry = byOrder.get(key) ?? { phones: new Set(), cpfs: new Set() };
    const phone = phoneKey(item.phone);
    if (phone) entry.phones.add(phone);
    const cpf = (item.cpf ?? "").replace(/\D/g, "");
    if (cpf.length === 11) entry.cpfs.add(cpf);
    byOrder.set(key, entry);
  }
  return byOrder;
}

/** Janela de atribuição (1 a 90 dias) e nome de cada campanha de /campanhas; sem janela própria vale a geral. */
async function campaignCatalog() {
  const [row, pricing] = await Promise.all([prisma.crmWorkspaceData.findUnique({ where: { key: "campaigns" }, select: { value: true } }), getMetaPricing()]);
  const list = Array.isArray(row?.value) ? (row.value as unknown as { id: string; nome?: string; attributionWindowDays?: unknown }[]) : [];
  const windows = new Map<string, number>();
  const names = new Map<string, string>();
  for (const campaign of list) {
    if (campaign.nome) names.set(campaign.id, campaign.nome);
    const days = Number(campaign.attributionWindowDays);
    if (Number.isFinite(days) && days >= 1) windows.set(campaign.id, Math.min(90, Math.round(days)));
  }
  return { windowOf: (id: string) => windows.get(id) ?? pricing.conversionWindowDays, nameOf: (id: string) => names.get(id) };
}

/**
 * Pedido (loja-número) → nome da campanha que levou à compra: uma consulta só para todos os pedidos novos do ciclo
 * (envios entregues nos 90 dias anteriores, cruzados pelo telefone do envio ou pelo CPF do cadastro que recebeu).
 */
async function matchCampaignOrders(items: SaleItem[], drafts: LiveOrder[]) {
  const result = new Map<string, string>();
  if (!drafts.length) return result;
  const byOrder = orderIdentities(items, new Set(drafts.map((order) => order.key)));
  const phones = [...new Set([...byOrder.values()].flatMap((entry) => [...entry.phones]))];
  const cpfs = [...new Set([...byOrder.values()].flatMap((entry) => [...entry.cpfs]))];
  if (!phones.length && !cpfs.length) return result;
  const firstDay = drafts.map((order) => order.orderDay ?? order.day ?? brDay()).sort()[0];
  const since = new Date(`${addDays(firstDay, -90)}T00:00:00-03:00`);
  // Só os cadastros com CPF dos pedidos (índice em cpfDigits): cruzar o envio com o cadastro inteiro varria todos os contatos.
  // CPF de cadastro fora da lista não casa com nenhum pedido, então devolver só os da lista não muda o resultado.
  const rows = await prisma.$queryRaw<{ campaign: string; sent: Date; pkey: string | null; cpf: string | null }[]>`
    WITH k AS (
      SELECT id, "cpfDigits" AS cpf FROM "Contact" WHERE "cpfDigits" = ANY(${cpfs.length ? cpfs : [""]}::text[])
    ), m AS MATERIALIZED (
      SELECT cm."campaignId", cm."sentAt", regexp_replace(cm.phone, '\D', '', 'g') AS d, cm."contactId"
      FROM "CampaignMessage" cm
      WHERE cm."sentAt" >= ${since} AND cm.status::text <> 'failed'
        AND (cm."deliveredAt" IS NOT NULL OR cm."readAt" IS NOT NULL OR cm."repliedAt" IS NOT NULL)
    ), n AS MATERIALIZED (
      SELECT "campaignId", "sentAt", CASE WHEN length(d) >= 12 AND d LIKE '55%' THEN substr(d, 3) ELSE d END AS d, "contactId" FROM m
    ), p AS MATERIALIZED (
      SELECT "campaignId", "sentAt", "contactId", CASE WHEN length(d) >= 10 THEN substr(d, 1, 2) || right(d, 8) END AS pkey FROM n
    )
    SELECT p."campaignId" AS campaign, p."sentAt" AS sent, p.pkey, k.cpf
    FROM p LEFT JOIN k ON k.id = p."contactId"
    WHERE p.pkey = ANY(${phones.length ? phones : [""]}::text[]) OR k.cpf IS NOT NULL`;
  if (!rows.length) return result;
  const touches: CampaignTouch[] = rows.map((row) => ({ campaignId: row.campaign, sentAt: new Date(row.sent), phone: row.pkey, cpf: row.cpf }));
  const catalog = await campaignCatalog();
  for (const order of drafts) {
    const identity = byOrder.get(order.key);
    if (!identity) continue;
    // Pedido faturado em outro dia: vale o dia do pedido, sem a hora (a hora do card é da nota).
    const placedAt = order.orderDay ? null : new Date(order.at);
    const name = orderCampaign({ saleDay: order.orderDay ?? order.day ?? brDay(), placedAt, phones: [...identity.phones], cpfs: [...identity.cpfs] }, touches, catalog);
    if (name) result.set(order.key, name);
  }
  return result;
}

/** Pedido (loja-número) → conversa do cliente no CRM (null = cliente do CRM sem conversa localizada). */
async function matchCrmOrders(items: SaleItem[], drafts: LiveOrder[]) {
  if (!drafts.length) return new Map<string, string | null>();
  const byOrder = orderIdentities(items, new Set(drafts.map((order) => order.key)));
  const phones = [...new Set([...byOrder.values()].flatMap((entry) => [...entry.phones]))];
  const cpfs = [...new Set([...byOrder.values()].flatMap((entry) => [...entry.cpfs]))];
  if (!phones.length && !cpfs.length) return new Map<string, string | null>();
  const days = drafts.map((order) => order.day ?? brDay()).sort();
  const since = new Date(`${addDays(days[0], -CRM_WINDOW_DAYS)}T00:00:00-03:00`);
  const until = new Date(`${addDays(days[days.length - 1], 1)}T00:00:00-03:00`);
  const contacts = await prisma.$queryRaw<CrmContact[]>`
    WITH inbound AS MATERIALIZED (
      SELECT cv."contactId", array_agg(DISTINCT to_char(m."createdAt" - interval '3 hours', 'YYYY-MM-DD')) AS days
      FROM "ChatConversation" cv JOIN "ChatMessage" m ON m."conversationId" = cv.id
      WHERE cv."lastInboundAt" >= ${since} AND m.author::text = 'customer' AND m."createdAt" >= ${since} AND m."createdAt" < ${until}
      GROUP BY cv."contactId"
    ), c AS (
      SELECT regexp_replace(COALESCE(ct.phone, ''), '[^0-9]', '', 'g') AS d, regexp_replace(COALESCE(ct.cpf, ''), '[^0-9]', '', 'g') AS cpf, i.days,
        (SELECT cv.id FROM "ChatConversation" cv WHERE cv."contactId" = ct.id ORDER BY cv."lastInboundAt" DESC NULLS LAST LIMIT 1) AS conv
      FROM inbound i JOIN "Contact" ct ON ct.id = i."contactId"
    ), n AS (
      SELECT CASE WHEN length(d) >= 12 AND d LIKE '55%' THEN substr(d, 3) ELSE d END AS d, cpf, conv, days FROM c
    )
    SELECT CASE WHEN length(d) >= 10 THEN substr(d, 1, 2) || right(d, 8) END AS pkey, NULLIF(cpf, '') AS cpf, conv, days FROM n
    WHERE (length(d) >= 10 AND substr(d, 1, 2) || right(d, 8) = ANY(${phones.length ? phones : [""]}::text[]))
       OR (cpf <> '' AND cpf = ANY(${cpfs.length ? cpfs : [""]}::text[]))`;
  return crmContactOrders(drafts.map((order) => {
    const entry = byOrder.get(order.key);
    return { key: order.key, saleDay: order.day ?? brDay(), phones: [...(entry?.phones ?? [])], cpfs: [...(entry?.cpfs ?? [])] };
  }), contacts);
}

/** UF do cadastro da loja (código do VMSet com ou sem zeros à esquerda); sem cadastro, sem UF. */
const storeState = (rows: StoreRow[], store: string) => {
  const code = store.replace(/^0+(?=\d)/, "");
  const state = rows.find((item) => storeErpCode(item.name) === code)?.state?.trim().toUpperCase();
  return state && /^[A-Z]{2}$/.test(state) ? state : undefined;
};

const storesOf = (orders: LiveSnapshot["orders"], rows: StoreRow[]) =>
  [...new Map(orders.map((order) => [order.store, { store: order.store, storeLabel: order.storeLabel, search: storeSearchText(rows, order.store), state: storeState(rows, order.store) }])).values()].sort((a, b) => a.storeLabel.localeCompare(b.storeLabel, "pt-BR", { numeric: true }));

/**
 * Vendas faturadas de um período (Esta semana, Este mês, Personalizado): mesma fonte e mesma regra do ao vivo
 * (pedido faturado no VMSet, total líquido oficial, dia de Brasília). A API do VMSet guarda cada período em cache.
 */
async function fetchPeriod(from: string, to: string, network: SalesNetwork = "own") {
  const path = network === "franchise" ? "/franchise/sales/range" : "/sales/range";
  // all=1: loja que vendeu entra, inclusive as já fechadas de código 100-199 e 1000-2999 (fora das demais telas).
  const url = `${API_URL()}${path}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}${network === "own" ? "&all=1" : ""}`;
  const response = await fetch(url, { headers: { "x-api-key": API_TOKEN() }, signal: AbortSignal.timeout(30_000), cache: "no-store" });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error === "franchise_not_configured" ? "franchise_not_configured" : `API do VMSet respondeu ${response.status}`);
  }
  const body = (await response.json()) as { items?: SaleItem[]; returns?: unknown; stores?: Record<string, string>; allStores?: boolean };
  return { allStores: network !== "own" || body.allStores === true, items: Array.isArray(body.items) ? body.items : [], returns: body.returns, names: body.stores && typeof body.stores === "object" ? body.stores : {} };
}

/** Rede própria (banco do VMSet) ou franquias (banco das franquias, mesma estrutura). */
export type SalesNetwork = "own" | "franchise";

/** Razão social da franquia como rótulo curto: "LJ502 - OTICAS SANCHES E COTRIM LTDA" → "Oticas Sanches e Cotrim". */
const franchiseName = (name: string | undefined) =>
  titlePlace(
    (name ?? "")
      .replace(/^\s*(LJ\s*)?\d+\s*-\s*/i, "")
      .replace(/\s*-\s*FILIAL\s+0*(\d+)\s*$/i, " Filial $1")
      .split(/\s+-\s+/)[0]
      .replace(/\b(LTDA|EIRELI|ME|EPP|S\/?A)\b\.?/gi, "")
      .replace(/\s{2,}/g, " ")
      .trim(),
  );

const franchiseLabeler = (names: Record<string, string>) => (store: string) => {
  const code = store.trim().replace(/^0+(?=\d)/, "");
  if (!code) return "Loja não informada";
  const name = franchiseName(names[code]);
  return name ? `Loja ${code} · ${name}` : `Loja ${code}`;
};

/**
 * Itens faturados crus (mesma fonte e regra do /vendas/ao-vivo) para recortes por vendedor/loja no app:
 * hoje vem do poller ao vivo; outro período, da API do VMSet.
 */
export async function soldItems(from: string, to: string): Promise<{ day: string; items: SaleItem[]; updatedAt: string; storeLabel: (store: string) => string }> {
  const storeLabel = labelerFor(await storeRows());
  const today = brDay();
  if (from === today && to === today) {
    const { snapshot, error } = await liveSnapshot();
    if (!snapshot) throw new Error(error ?? "Carregando as vendas do dia...");
    return { day: snapshot.day, items: state.items, updatedAt: snapshot.updatedAt, storeLabel };
  }
  const { items } = await fetchPeriod(from, to);
  return { day: from, items, updatedAt: new Date().toISOString(), storeLabel };
}

/**
 * Período guardado no Redis: várias telas (e o recarregar de cada uma) dividem o mesmo cálculo. Período que inclui
 * hoje vale 20 s (as franquias atualizam a cada 15 s); período fechado, 5 min.
 */
export async function periodSnapshot(from: string, to: string, network: SalesNetwork = "own"): Promise<LiveSnapshot> {
  return cached(`vendas:periodo:${network}:${from}:${to}`, to >= brDay() ? 20 : 300, () => loadPeriodSnapshot(from, to, network));
}

/** A API do VMSet ainda é a versão anterior (reinicia logo depois do deploy): respondeu sem todas as lojas. */
export class PartialStoresError extends Error {}

/**
 * Pedidos, devoluções e lojas do período para a visão "Este ano". O mês somado fica guardado por dias: se o cruzamento
 * com CRM ou campanhas falhar, a consulta falha (e é refeita) em vez de guardar WhatsApp zerado.
 */
export async function periodOrders(from: string, to: string, network: SalesNetwork, requireAll = false): Promise<Pick<LiveSnapshot, "orders" | "returns" | "stores">> {
  const body = await fetchPeriod(from, to, network);
  if (requireAll && !body.allStores) throw new PartialStoresError();
  const rows = network === "franchise" ? [] : await storeRows();
  const storeLabel = network === "franchise" ? franchiseLabeler(body.names) : labelerFor(rows);
  const draft = buildOrders(body.items, from, { storeLabel });
  const [matched, campaigns] = await Promise.all([matchCrmOrders(body.items, draft), matchCampaignOrders(body.items, draft)]);
  const orders = buildOrders(body.items, from, { storeLabel, fromCrm: (key) => isCrmOrder(key, matched, campaigns), campaignOf: (key) => campaigns.get(key) ?? null });
  return { orders, returns: parseReturns(body.returns, from), stores: storesOf(orders, rows) };
}

async function loadPeriodSnapshot(from: string, to: string, network: SalesNetwork): Promise<LiveSnapshot> {
  const body = await fetchPeriod(from, to, network);
  const items = body.items;
  const returns = parseReturns(body.returns, from);
  // Franquias: o cadastro de lojas do CRM é da rede própria (mesmo número pode ser outra loja); o rótulo vem do banco delas.
  const rows = network === "franchise" ? [] : await storeRows();
  const storeLabel = network === "franchise" ? franchiseLabeler(body.names) : labelerFor(rows);
  const draft = buildOrders(items, from, { storeLabel });
  const [matched, campaigns] = await Promise.all([
    matchCrmOrders(items, draft).catch((error) => {
      console.error("[vendas-periodo] cruzamento CRM:", error);
      return new Map<string, string | null>();
    }),
    matchCampaignOrders(items, draft).catch((error) => {
      console.error("[vendas-periodo] campanhas:", error);
      return new Map<string, string>();
    }),
  ]);
  // Venda atribuída a campanha de WhatsApp disparada pelo CRM também é venda via WhatsApp / CRM (mesmo sem o cliente
  // ter respondido): o pedido conta uma vez só, com o vínculo da campanha preservado.
  const orders = buildOrders(items, from, { storeLabel, fromCrm: (key) => isCrmOrder(key, matched, campaigns), conversationOf: (key) => matched.get(key) ?? null, campaignOf: (key) => campaigns.get(key) ?? null });
  return { day: from, from, to, updatedAt: new Date().toISOString(), seq: 0, orders, returns, kpis: dayKpis(orders, returns), stores: storesOf(orders, rows) };
}

/** Meta alterada: todas as telas abertas no canal ao vivo recebem na hora (sem esperar o ciclo do VMSet). */
export function broadcastGoal(store: string | null, goal: Extract<LiveEvent, { type: "goal" }>["goal"]) {
  emit({ type: "goal", store, goal });
}

function emit(event: LiveEvent) {
  for (const listener of state.listeners) {
    try {
      listener(event);
    } catch {
      state.listeners.delete(listener);
    }
  }
}

async function tick() {
  const response = await fetch(`${API_URL()}/sales/today?all=1`, { headers: { "x-api-key": API_TOKEN() }, signal: AbortSignal.timeout(15_000), cache: "no-store" });
  if (!response.ok) throw new Error(`API do VMSet respondeu ${response.status}`);
  const body = (await response.json()) as { day?: string; items?: SaleItem[]; returns?: unknown };
  const day = body.day && /^\d{4}-\d{2}-\d{2}$/.test(body.day) ? body.day : brDay();
  const items = Array.isArray(body.items) ? body.items : [];
  const returns = parseReturns(body.returns, day);
  const previous = state.snapshot;
  const dayChanged = !previous || previous.day !== day;
  if (dayChanged) {
    state.crmKeys = new Set();
    state.crmConversations = new Map();
    state.campaigns = new Map();
    state.resolved = new Set();
  }
  const rows = await storeRows();
  const label = labelerFor(rows);
  const draft = buildOrders(items, day, { storeLabel: label });
  await resolveCrmOrders(items, draft).catch((error) => console.error("[vendas-ao-vivo] cruzamento CRM:", error));
  const orders = buildOrders(items, day, { storeLabel: label, fromCrm: (key) => isCrmOrder(key, state.crmKeys, state.campaigns), conversationOf: (key) => state.crmConversations.get(key) ?? null, campaignOf: (key) => state.campaigns.get(key) ?? null });
  const changed = dayChanged ? orders : changedOrders(previous.orders, orders);
  const removed = !dayChanged && previous.orders.length > 0 && orders.length < previous.orders.length;
  const stores = storesOf(orders, rows);
  const seq = (previous?.seq ?? 0) + (changed.length || removed ? 1 : 0);
  const returnsChanged = JSON.stringify(previous?.returns ?? []) !== JSON.stringify(returns);
  const snapshot: LiveSnapshot = { day, updatedAt: new Date().toISOString(), seq: seq + (returnsChanged && !changed.length && !removed ? 1 : 0), orders, returns, kpis: dayKpis(orders, returns), stores };
  state.snapshot = snapshot;
  state.items = items;
  state.error = null;
  // Virada do dia ou pedido cancelado (saiu do VMSet): retrato inteiro; senão, só os pedidos novos/alterados
  // (as devoluções do dia vão sempre inteiras: são poucas).
  if (dayChanged || removed) emit({ type: "snapshot", snapshot });
  else emit({ type: "orders", orders: changed, returns, kpis: snapshot.kpis, seq: snapshot.seq, updatedAt: snapshot.updatedAt, stores });
}

function runOnce() {
  state.running ??= tick()
    .catch((error) => {
      state.error = error instanceof Error ? error.message : "falha ao consultar o VMSet";
      console.error("[vendas-ao-vivo]", state.error);
    })
    .finally(() => {
      state.running = null;
    });
  return state.running;
}

function ensurePolling() {
  state.lastDemand = Date.now();
  if (state.timer) return;
  state.timer = setInterval(() => {
    if (!state.listeners.size && Date.now() - state.lastDemand > IDLE_MS) {
      clearInterval(state.timer!);
      state.timer = null;
      return;
    }
    void runOnce();
  }, POLL_MS);
  void runOnce();
}

/** Retrato atual (consulta leve do navegador quando o canal ao vivo cai). */
export async function liveSnapshot(): Promise<{ snapshot: LiveSnapshot | null; error: string | null }> {
  ensurePolling();
  if (!state.snapshot && state.running) await Promise.race([state.running, new Promise((resolve) => setTimeout(resolve, 12_000))]);
  return { snapshot: state.snapshot, error: state.snapshot ? null : state.error };
}

/** Assina o canal ao vivo; devolve a função para sair. */
export function subscribeLive(listener: (event: LiveEvent) => void) {
  state.listeners.add(listener);
  ensurePolling();
  return () => {
    state.listeners.delete(listener);
  };
}

/** Só para diagnóstico/testes do relógio: quantos navegadores no canal. */
export const liveListeners = () => state.listeners.size;

