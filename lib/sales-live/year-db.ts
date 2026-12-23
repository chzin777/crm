import "server-only";
import { cached } from "@/lib/cache";
import { brDay } from "@/lib/br-time";
import { ecommerceSnapshot } from "@/lib/sales-live/ecommerce";
import { PartialStoresError, periodOrders } from "@/lib/sales-live/live-db";
import { shiftDay } from "@/lib/sales-live/feed";
import { aggregateMonth, buildYear, yearPlan, type MonthRange, type MonthSales, type YearResponse } from "@/lib/sales-live/year";
import { clockOf, ordersUntil } from "@/lib/sales-live/yoy";

/**
 * Ano do /vendas/ao-vivo: soma mês a mês e guarda só a soma. Um mês da rede própria leva uns 5 s no VMSet e a API dele
 * atende uma consulta por vez (a mesma fila do ao vivo), então os meses fechados são buscados em segundo plano, um a
 * um e com folga entre eles; a tela acompanha o andamento. Depois da primeira vez saem do Redis.
 */
export type YearNetwork = "own" | "franchise" | "ecommerce";

const HOUR = 3_600;
/** Mês encerrado há pouco ainda recebe acerto no VMSet: refaz em 6 h; os mais antigos, em 30 dias. */
const RECENT_DAYS = 62;
const PAUSE_MS = 2_000;
const RETRY_MS = 20_000;
const MEMORY_MS = HOUR * 1000;
const WAIT_MS = 4_000;

type Job = { running: Promise<void> | null; failedAt: number };
const globalYear = globalThis as unknown as { __salesYear?: { months: Map<string, { at: number; data: MonthSales }>; jobs: Map<YearNetwork, Job> } };
const memory = (globalYear.__salesYear ??= { months: new Map(), jobs: new Map() });

/** v3 (rede própria): inclui as lojas 100-199 e 1000-2999 que venderam. */
const keyOf = (network: YearNetwork, range: MonthRange, version = network === "own" ? "v3" : "v2") => `${version}:${network}:${range.from}:${range.to}`;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function loadMonth(network: YearNetwork, range: MonthRange, cutoff: string | null = null, requireAll = false): Promise<MonthSales> {
  const data = network === "ecommerce" ? await ecommerceSnapshot(range.from, range.to) : await periodOrders(range.from, range.to, network, requireAll);
  return aggregateMonth({ ...data, orders: ordersUntil(data.orders, range.to, cutoff) });
}

/** Busca os meses fechados que faltam (ou venceram), um por vez. */
function ensureMonths(network: YearNetwork, ranges: MonthRange[], today: string): Promise<void> | null {
  const job = memory.jobs.get(network) ?? { running: null, failedAt: 0 };
  memory.jobs.set(network, job);
  if (job.running) return job.running;
  const due = ranges.filter((range) => Date.now() - (memory.months.get(keyOf(network, range))?.at ?? 0) >= MEMORY_MS);
  if (!due.length || Date.now() - job.failedAt < RETRY_MS) return null;
  job.running = (async () => {
    for (const range of due) {
      const ttl = range.to >= shiftDay(today, -RECENT_DAYS) ? 6 * HOUR : 30 * 24 * HOUR;
      const started = Date.now();
      let at = 0;
      const data = await cached(`vendas:ano:${keyOf(network, range)}`, ttl, () => loadMonth(network, range, null, network === "own")).catch((error) => {
        if (!(error instanceof PartialStoresError)) throw error;
        // API ainda na versão anterior: usa o mês antigo por 1 min e tenta de novo, sem guardar mês incompleto por dias.
        at = Date.now() - MEMORY_MS + 60_000;
        return cached(`vendas:ano:${keyOf(network, range, "v2")}`, ttl, () => loadMonth(network, range));
      });
      memory.months.set(keyOf(network, range), { at: at || Date.now(), data });
      if (Date.now() - started > 500) await sleep(PAUSE_MS);
    }
  })()
    .catch((error) => {
      job.failedAt = Date.now();
      console.error("[vendas-ano]", network, error instanceof Error ? error.message : error);
    })
    .finally(() => {
      job.running = null;
    });
  return job.running;
}

export async function yearSales(network: YearNetwork): Promise<YearResponse> {
  const today = brDay();
  const plan = yearPlan(today);
  const ranges = [...plan.closed, ...plan.lastYear];
  const job = ensureMonths(network, ranges, today);
  const months = () => ranges.map((range) => memory.months.get(keyOf(network, range))?.data);
  if (job && months().some((month) => !month)) await Promise.race([job, sleep(WAIT_MS)]);
  const loaded = months().filter((month): month is MonthSales => !!month);
  if (loaded.length < ranges.length) return { ready: loaded.length, total: ranges.length, snapshot: null };
  const snapshot = await cached(`vendas:ano:retrato:v3:${network}:${today}`, 60, async () => {
    const now = new Date().toISOString();
    const cutoff = clockOf(now);
    const current = await loadMonth(network, plan.current);
    const lastPartial = await loadMonth(network, plan.lastPartial, cutoff);
    return buildYear({ today, cutoff, updatedAt: now, closed: loaded.slice(0, plan.closed.length), lastYear: loaded.slice(plan.closed.length), current, lastPartial });
  });
  return { ready: ranges.length, total: ranges.length, snapshot };
}
