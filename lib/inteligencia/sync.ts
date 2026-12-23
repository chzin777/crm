import "server-only";
import { createHash } from "node:crypto";
import { bumpDataVersion, withLock } from "@/lib/inteligencia/cache";
import { insertBatches, query, transaction } from "@/lib/inteligencia/db";
import { cleanBrand, NON_RETAIL, normalize, paymentGroup, regionOf, storeCode, storeLabels } from "@/lib/inteligencia/stores";
import { fetchProducts, fetchReturns, fetchSales, fetchStock, type ReturnItem } from "@/lib/inteligencia/vmset";
import { closedStoreCodes } from "@/lib/sales-live/live-db";

/**
 * Lojas encerradas (inativas em /lojas): as vendas e devoluções que fizeram contam no faturamento (loja que vendeu
 * entra, como no /vendas/ao-vivo); só o estoque delas fica fora, então não entram em compra, remanejo nem gaps.
 */
let closedStores = new Set<number>();
const isClosed = (store: number | string) => closedStores.has(Number(store));

async function refreshClosedStores(): Promise<boolean> {
  const codes = await closedStoreCodes().catch(() => null);
  if (!codes) return false;
  closedStores = new Set([...codes].map(Number).filter(Number.isFinite));
  const list = [...closedStores].sort((a, b) => a - b);
  const signature = list.join(",");
  const rows = await query<{ valor: string | null }>("SELECT valor FROM inteligencia.sync_estado WHERE chave = 'lojas-encerradas'");
  if ((rows[0]?.valor ?? "") === signature) return false;
  await transaction(async (c) => {
    if (list.length) await c.query("DELETE FROM inteligencia.estoque WHERE loja = ANY($1::int[])", [list]);
    await c.query(
      "INSERT INTO inteligencia.sync_estado (chave, valor, atualizado_em) VALUES ('lojas-encerradas', $1, now()) ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor, atualizado_em = now()",
      [signature],
    );
  });
  return true;
}

/**
 * Espelho incremental do VMSet no Postgres (schema inteligencia), para as telas nunca consultarem o Oracle direto:
 *  - produtos: a cada 6 h; estoque: a cada 15 min (+ retrato diário por loja/marca/categoria);
 *  - vendas: dia a dia, em páginas de 7 dias, uma página por vez. Cada página é gravada inteira numa transação
 *    (ou nada é gravado), e o dia só conta como sincronizado depois do COMMIT: a tela nunca mostra meio período.
 *  - os últimos dias são relidos (nota emitida/devolvida depois) a cada 2 h.
 */
const PAGE_DAYS = 7;
const PRODUCTS_EVERY_MS = 6 * 3600_000;
const STOCK_EVERY_MS = 15 * 60_000;
const RECENT_DAYS = 3;
const RECENT_EVERY_MS = 2 * 3600_000;
/** Páginas de vendas por rodada (a carga inicial termina em algumas rodadas, sem picos no Oracle). */
const MAX_PAGES_PER_RUN = Number(process.env.INTEL_SYNC_MAX_PAGES ?? 12);
const PAUSE_MS = 1500;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const DAY = 86_400_000;
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const parseDay = (s: string) => new Date(`${s}T00:00:00Z`);
export const addDays = (s: string, n: number) => isoDay(new Date(parseDay(s).getTime() + n * DAY));

/** Hoje no horário de Brasília. */
export function todayBR(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

/** Início do histórico: 1º dia do mês, 16 meses atrás (cobre "mesmo período do ano anterior" de 90 dias). */
export function historyStart(): string {
  if (process.env.INTEL_SYNC_DESDE) return process.env.INTEL_SYNC_DESDE;
  const t = parseDay(todayBR());
  return isoDay(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - 16, 1)));
}

const hashCpf = (cpf: string | null) => (cpf ? createHash("sha256").update(`intel:${cpf}`).digest("hex").slice(0, 32) : null);

async function getState(key: string): Promise<number> {
  const rows = await query<{ atualizado_em: Date }>("SELECT atualizado_em FROM inteligencia.sync_estado WHERE chave = $1", [key]);
  return rows[0]?.atualizado_em.getTime() ?? 0;
}

async function setState(key: string, value: string) {
  await query(
    "INSERT INTO inteligencia.sync_estado (chave, valor, atualizado_em) VALUES ($1, $2, now()) ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor, atualizado_em = now()",
    [key, value],
  );
}

export async function syncProducts() {
  const { items } = await fetchProducts();
  const seen = new Set<string>();
  const rows: unknown[][] = [];
  for (const p of items) {
    if (!p[0] || seen.has(p[0])) continue;
    seen.add(p[0]);
    rows.push([p[0], p[1] ?? p[0], cleanBrand(p[4]), normalize(p[5]) || "OUTROS", p[13] ?? 0]);
  }
  if (rows.length < 1000) throw new Error(`catálogo incompleto (${rows.length} produtos): mantido o anterior`);
  await transaction(async (c) => {
    await c.query("DELETE FROM inteligencia.produto");
    await insertBatches(
      c,
      "inteligencia.produto",
      [
        { name: "codigo", type: "text" },
        { name: "descricao", type: "text" },
        { name: "marca", type: "text" },
        { name: "categoria", type: "text" },
        { name: "preco", type: "numeric" },
      ],
      rows,
      5000,
    );
  });
  await setState("produtos", String(rows.length));
  return rows.length;
}

export async function syncStock() {
  const { items, at } = await fetchStock();
  const stores = new Map<string, string>();
  const totals = new Map<string, number>();
  for (const [code, unit, unitName, available] of items) {
    const store = storeCode(unitName);
    if (!store || NON_RETAIL.test(unitName) || String(Number(unit)) !== store || available <= 0 || isClosed(store)) continue;
    stores.set(store, unitName);
    const key = `${store}|${code}`;
    totals.set(key, (totals.get(key) ?? 0) + available);
  }
  if (!totals.size) throw new Error("estoque vazio: mantido o anterior");
  const rows = [...totals].map(([key, qty]) => {
    const [store, code] = key.split("|");
    return [Number(store), code, qty];
  });
  const day = todayBR();
  await transaction(async (c) => {
    await c.query("DELETE FROM inteligencia.estoque");
    await insertBatches(
      c,
      "inteligencia.estoque",
      [
        { name: "loja", type: "int" },
        { name: "produto", type: "text" },
        { name: "qtd", type: "numeric" },
      ],
      rows,
      5000,
    );
    for (const [store, name] of stores) {
      const { label, sub } = storeLabels(store, name);
      await c.query(
        `INSERT INTO inteligencia.loja (codigo, nome, regiao, rotulo, sub) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (codigo) DO UPDATE SET nome = EXCLUDED.nome, regiao = EXCLUDED.regiao, rotulo = EXCLUDED.rotulo, sub = EXCLUDED.sub`,
        [Number(store), name, regionOf(store), label, sub],
      );
    }
    // Retrato do dia por loja/marca/categoria: base para a cobertura histórica daqui em diante.
    await c.query("DELETE FROM inteligencia.estoque_diario WHERE dia = $1", [day]);
    await c.query(
      `INSERT INTO inteligencia.estoque_diario (dia, loja, marca, categoria, qtd, valor)
       SELECT $1::date, e.loja, p.marca, p.categoria, SUM(e.qtd), SUM(e.qtd * p.preco)
       FROM inteligencia.estoque e JOIN inteligencia.produto p ON p.codigo = e.produto
       GROUP BY e.loja, p.marca, p.categoria`,
      [day],
    );
  });
  await setState("estoque", String(at));
  return rows.length;
}

/** Dias (do mais recente ao mais antigo) agrupados em páginas contíguas de até 7 dias. */
export function pagesOf(days: string[]): [string, string][] {
  const pages: [string, string][] = [];
  for (const d of days) {
    const page = pages[pages.length - 1];
    if (page && addDays(page[0], -1) === d && (parseDay(page[1]).getTime() - parseDay(d).getTime()) / DAY < PAGE_DAYS) page[0] = d;
    else pages.push([d, d]);
  }
  return pages;
}

/**
 * Páginas a ler: missing = dias que faltam ou recentes a reler; partial = dias já espelhados sem todas as lojas
 * (antes de as encerradas e os códigos 100-199/1000-2999 contarem), relidos uma única vez.
 */
async function pendingPages(): Promise<{ missing: [string, string][]; partial: [string, string][] }> {
  const start = historyStart();
  const last = addDays(todayBR(), -1);
  const rows = await query<{ dia: string; sincronizado_em: Date; todas_lojas: boolean }>(
    "SELECT to_char(dia, 'YYYY-MM-DD') AS dia, sincronizado_em, todas_lojas FROM inteligencia.sync_dia WHERE dia >= $1",
    [start],
  );
  const synced = new Map(rows.map((r) => [r.dia, r]));
  const recentFrom = addDays(last, -(RECENT_DAYS - 1));
  const missing: string[] = [];
  const partial: string[] = [];
  // Mais recentes primeiro: a tela fica útil logo, e o histórico antigo vem nas rodadas seguintes.
  for (let d = last; d >= start; d = addDays(d, -1)) {
    const row = synced.get(d);
    if (!row || (d >= recentFrom && Date.now() - row.sincronizado_em.getTime() > RECENT_EVERY_MS)) missing.push(d);
    else if (!row.todas_lojas) partial.push(d);
  }
  return { missing: pagesOf(missing), partial: pagesOf(partial) };
}

/** Identidade da devolução no espelho: um registro por loja, pedido, dia, marca e produto. */
const returnId = (store: number, r: ReturnItem) => `${store}|${r.order}|${r.date}|${normalize(r.brand)}|${normalize(r.description)}`;

const REASONS_STATE = "devolucoes-motivo";

/**
 * Motivo das devoluções já espelhadas antes de o campo existir: relê só as devoluções (consulta leve), mês a mês, e
 * preenche o que está vazio. As notas anteriores a fev/2026 não têm motivo no VMSet e ficam sem. Roda até completar uma vez; depois o motivo já vem na sincronização normal.
 */
async function fillReturnReasons(): Promise<boolean> {
  if (await getState(REASONS_STATE)) return false;
  const [span] = await query<{ de: string | null; ate: string | null }>(
    "SELECT to_char(MIN(dia), 'YYYY-MM-DD') de, to_char(MAX(dia), 'YYYY-MM-DD') ate FROM inteligencia.devolucao WHERE motivo IS NULL",
  );
  for (let from = span?.de; from && span?.ate && from <= span.ate; from = addDays(from, 31)) {
    const { items } = await fetchReturns(from, addDays(from, 30));
    if (items.length && !("reason" in items[0])) throw new Error("a API do VMSet ainda não manda o motivo");
    const reasons = new Map(items.flatMap((r) => (r.reason ? [[returnId(Number(r.store), r), normalize(r.reason)] as const] : [])));
    await query(
      "UPDATE inteligencia.devolucao d SET motivo = x.motivo FROM unnest($1::text[], $2::text[]) AS x(id, motivo) WHERE d.id = x.id AND d.motivo IS NULL",
      [[...reasons.keys()], [...reasons.values()]],
    );
    await sleep(PAUSE_MS);
  }
  await setState(REASONS_STATE, "ok");
  return true;
}

/** requireAll: dia já espelhado só é regravado se a API mandar todas as lojas (senão nada muda e fica para depois). */
export async function syncSalesPage(from: string, to: string, productByDescription: Map<string, { code: string; brand: string }>, requireAll = false) {
  const { items, returns = [], allStores = false } = await fetchSales(from, to);
  if (requireAll && !allStores) throw new Error("a API do VMSet ainda não manda todas as lojas");
  const sales = new Map<string, unknown[]>();
  for (const s of items) {
    const store = Number(s.store);
    if (!s.id || !s.date || !Number.isFinite(store) || s.date < from || s.date > to) continue;
    const product = productByDescription.get(normalize(s.description));
    sales.set(s.id, [
      s.id,
      s.date,
      store,
      s.order ?? "",
      hashCpf(s.cpf),
      product?.brand ?? cleanBrand(s.brand),
      normalize(s.category) || "OUTROS",
      s.description,
      product?.code ?? null,
      s.quantity || 0,
      s.amount || 0,
      paymentGroup(s.payment),
    ]);
  }
  const devolutions = new Map<string, unknown[]>();
  for (const r of returns) {
    const store = Number(r.store);
    if (!r.date || !Number.isFinite(store) || r.date < from || r.date > to) continue;
    const product = productByDescription.get(normalize(r.description));
    const id = returnId(store, r);
    const prev = devolutions.get(id);
    if (prev) {
      prev[7] = (prev[7] as number) + Math.abs(r.quantity || 0);
      prev[8] = (prev[8] as number) + Math.abs(r.amount || 0);
      continue;
    }
    devolutions.set(id, [id, r.date, store, r.order ?? "", product?.brand ?? cleanBrand(r.brand), normalize(r.category) || "OUTROS", product?.code ?? null, Math.abs(r.quantity || 0), Math.abs(r.amount || 0), normalize(r.reason) || null]);
  }

  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const perDay = (rows: Iterable<unknown[]>) => {
    const map = new Map<string, number>();
    for (const row of rows) map.set(row[1] as string, (map.get(row[1] as string) ?? 0) + 1);
    return map;
  };
  const saleCount = perDay(sales.values());
  const returnCount = perDay(devolutions.values());

  await writePage(from, to, days, sales, devolutions, saleCount, returnCount, allStores);
  return { items: sales.size, returns: devolutions.size };
}

/** Grava a página inteira numa transação: apaga os dias do intervalo e regrava vendas, devoluções e a marca de sincronização. */
async function writePage(
  from: string,
  to: string,
  days: string[],
  sales: Map<string, unknown[]>,
  devolutions: Map<string, unknown[]>,
  saleCount: Map<string, number>,
  returnCount: Map<string, number>,
  allStores: boolean,
) {
  const codes = [...new Set([...sales.values(), ...devolutions.values()].map((row) => row[2] as number))];
  await transaction(async (c) => {
    // Loja sem estoque (encerrada) também precisa existir na lista de lojas para aparecer nos relatórios.
    for (const code of codes) {
      const name = `LJ ${code}`;
      const { label, sub } = storeLabels(String(code), name);
      await c.query("INSERT INTO inteligencia.loja (codigo, nome, regiao, rotulo, sub) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (codigo) DO NOTHING", [code, name, regionOf(code), label, sub]);
    }
    await c.query("DELETE FROM inteligencia.venda_item WHERE dia BETWEEN $1 AND $2", [from, to]);
    await c.query("DELETE FROM inteligencia.devolucao WHERE dia BETWEEN $1 AND $2", [from, to]);
    await c.query("DELETE FROM inteligencia.sync_dia WHERE dia BETWEEN $1 AND $2", [from, to]);
    await insertBatches(
      c,
      "inteligencia.venda_item",
      ["id", "dia", "loja", "pedido", "cliente", "marca", "categoria", "descricao", "produto", "qtd", "valor", "pagamento"].map((name, i) => ({
        name,
        type: ["text", "date", "int", "text", "text", "text", "text", "text", "text", "numeric", "numeric", "text"][i],
      })),
      [...sales.values()],
    );
    await insertBatches(
      c,
      "inteligencia.devolucao",
      ["id", "dia", "loja", "pedido", "marca", "categoria", "produto", "qtd", "valor", "motivo"].map((name, i) => ({
        name,
        type: ["text", "date", "int", "text", "text", "text", "text", "numeric", "numeric", "text"][i],
      })),
      [...devolutions.values()],
    );
    await insertBatches(
      c,
      "inteligencia.sync_dia",
      [
        { name: "dia", type: "date" },
        { name: "itens", type: "int" },
        { name: "devolucoes", type: "int" },
        { name: "todas_lojas", type: "boolean" },
      ],
      days.map((d) => [d, saleCount.get(d) ?? 0, returnCount.get(d) ?? 0, allStores]),
    );
  });
}

async function productIndex() {
  const rows = await query<{ codigo: string; descricao: string; marca: string }>("SELECT codigo, descricao, marca FROM inteligencia.produto");
  const map = new Map<string, { code: string; brand: string }>();
  for (const r of rows) {
    const key = normalize(r.descricao);
    if (key && !map.has(key)) map.set(key, { code: r.codigo, brand: r.marca });
  }
  return map;
}

export type SyncResult = { products?: number; stock?: number; pages: number; pendingPages: number; errors: string[] };

/** Uma rodada de sincronização (com trava no Redis: nunca duas ao mesmo tempo, nem entre containers). */
export async function runSync(options: { maxPages?: number } = {}): Promise<SyncResult | null> {
  return withLock("sync", 3600, async () => {
    const result: SyncResult = { pages: 0, pendingPages: 0, errors: [] };
    let changed = false;
    try {
      changed = await refreshClosedStores();
    } catch (error) {
      result.errors.push(`lojas encerradas: ${(error as Error).message}`);
    }
    try {
      if (Date.now() - (await getState("produtos")) > PRODUCTS_EVERY_MS) {
        result.products = await syncProducts();
        changed = true;
      }
    } catch (error) {
      result.errors.push(`produtos: ${(error as Error).message}`);
    }
    try {
      if (Date.now() - (await getState("estoque")) > STOCK_EVERY_MS) {
        result.stock = await syncStock();
        changed = true;
      }
    } catch (error) {
      result.errors.push(`estoque: ${(error as Error).message}`);
    }
    try {
      const { missing, partial } = await pendingPages();
      const pages = [...missing.map((page) => ({ page, requireAll: false })), ...partial.map((page) => ({ page, requireAll: true }))];
      const index = pages.length ? await productIndex() : new Map();
      const limit = options.maxPages ?? MAX_PAGES_PER_RUN;
      for (const { page: [from, to], requireAll } of pages.slice(0, limit)) {
        try {
          await syncSalesPage(from, to, index, requireAll);
          result.pages++;
          changed = true;
        } catch (error) {
          // Página com erro fica pendente (nenhum dia dela é marcado) e volta na próxima rodada.
          result.errors.push(`vendas ${from}..${to}: ${(error as Error).message}`);
          break;
        }
        await sleep(PAUSE_MS);
      }
      result.pendingPages = Math.max(0, pages.length - result.pages);
    } catch (error) {
      result.errors.push(`vendas: ${(error as Error).message}`);
    }
    try {
      if (await fillReturnReasons()) changed = true;
    } catch (error) {
      result.errors.push(`motivos das devoluções: ${(error as Error).message}`);
    }
    if (changed) await bumpDataVersion();
    if (result.errors.length) console.error("[sync]", result.errors.join(" | "));
    return result;
  });
}

/** Situação da cobertura de dados de um intervalo: dias sem sincronizar impedem conclusões. */
export async function missingDays(from: string, to: string): Promise<string[]> {
  const rows = await query<{ dia: string }>(
    `SELECT to_char(d, 'YYYY-MM-DD') AS dia FROM generate_series($1::date, $2::date, interval '1 day') d
     WHERE NOT EXISTS (SELECT 1 FROM inteligencia.sync_dia s WHERE s.dia = d::date)`,
    [from, to],
  );
  return rows.map((r) => r.dia);
}
