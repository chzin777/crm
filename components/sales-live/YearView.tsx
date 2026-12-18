"use client";

import { memo, useEffect, useMemo, useState } from "react";
import { Activity, ArrowDownRight, ArrowUpRight, BadgeDollarSign, CalendarDays, History, Loader2, Receipt, ShoppingBag, Trophy, Users } from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartTooltip, cardClass, chartTheme } from "@/components/dashboard/DashboardKit";
import { LeaderboardCard } from "@/components/sales-live/LeaderboardCard";
import { SourceCards } from "@/components/sales-live/SourceCards";
import { formatMoney, returnRate, type SaleSource } from "@/lib/sales-live/feed";
import { changeLabel, summarizeYear, yearSellerLeaders, yearStoreLeaders, type YearPoint, type YearResponse, type YearSnapshot, type yearStores } from "@/lib/sales-live/year";
import { formatPct, monthReachPct, yoyChange } from "@/lib/sales-live/yoy";

const REFRESH_MS = 60_000;
const PROGRESS_MS = 3_000;
const RETRY_MS = 20_000;

export type YearState = { network: string; snapshot: YearSnapshot | null; ready: number; total: number; error: string };

/** Ano da rede escolhida; param null = visão fechada (não consulta). Acompanha a soma do histórico e depois atualiza a cada 1 min. */
export function useYearSales(param: string | null): YearState {
  const [state, setState] = useState<YearState | null>(null);
  useEffect(() => {
    if (param === null) return;
    const controller = new AbortController();
    let timer = 0;
    const load = async () => {
      let wait = REFRESH_MS;
      try {
        const response = await fetch(`/api/vendas/ao-vivo/ano?${param}`, { cache: "no-store", signal: controller.signal });
        const body = (await response.json().catch(() => ({}))) as { data?: YearResponse; error?: string };
        if (!response.ok || !body.data) throw new Error(body.error ?? "Não foi possível carregar o ano.");
        const { data } = body;
        if (!data.snapshot) wait = PROGRESS_MS;
        setState((current) => ({ network: param, ready: data.ready, total: data.total, snapshot: data.snapshot ?? (current?.network === param ? current.snapshot : null), error: "" }));
      } catch (cause) {
        if (controller.signal.aborted) return;
        wait = RETRY_MS;
        const error = cause instanceof Error ? cause.message : "Sem conexão.";
        setState((current) => (current?.network === param ? { ...current, error } : { network: param, snapshot: null, ready: 0, total: 0, error }));
      }
      if (!controller.signal.aborted) timer = window.setTimeout(() => void load(), wait);
    };
    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [param]);
  return state && state.network === param ? state : { network: param ?? "", snapshot: null, ready: 0, total: 0, error: "" };
}

/** Tabela sem centavos: as quatro colunas cabem no celular sem rolar. */
const wholeMoney = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

const axisMoney =(value: number) =>
  value >= 1_000_000 ? `${(value / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi` : value >= 1000 ? `${(value / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} mil` : String(value);

function ChangeBadge({ current, previous, dark = false }: { current: number; previous: number; dark?: boolean }) {
  const change = yoyChange(current, previous);
  const tone = change.direction === "up" ? (dark ? "bg-emerald-400/15 text-emerald-300" : "bg-emerald-50 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300")
    : change.direction === "down" ? (dark ? "bg-red-400/15 text-red-300" : "bg-red-50 text-red-700 dark:bg-red-400/15 dark:text-red-300")
      : dark ? "bg-white/10 text-white/70" : "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300";
  const Arrow = change.direction === "down" ? ArrowDownRight : ArrowUpRight;
  return (
    <span className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 font-bold tabular-nums ${tone}`} aria-label={change.pct === null ? changeLabel(current, previous) : `${formatPct(change.pct)} em relação ao ano passado`}>
      {change.pct !== null && <Arrow className="h-3.5 w-3.5" />}{changeLabel(current, previous)}
    </span>
  );
}

const MonthsChart = memo(function MonthsChart({ points, year, isDark }: { points: YearPoint[]; year: number; isDark: boolean }) {
  const theme = chartTheme(isDark);
  // Mês que ainda não chegou mostra o mês cheio do ano passado (referência do que vem pela frente).
  const data = points.map((point) => ({ ...point, previous: point.status === "future" ? point.lastFull : point.lastYear }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 8, right: 0, left: -6, bottom: 0 }} barGap={2}>
        <CartesianGrid stroke={theme.grid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: theme.tick, fontSize: 11 }} dy={6} interval={0} />
        <YAxis axisLine={false} tickLine={false} tick={{ fill: theme.tick, fontSize: 11 }} width={58} tickFormatter={axisMoney} />
        <Tooltip content={<ChartTooltip format={(item) => formatMoney(Number(item.value ?? 0))} />} cursor={{ fill: theme.cursor, radius: 8 }} />
        <Bar dataKey="previous" name={String(year - 1)} fill={isDark ? "#64748b" : "#cbd5e1"} radius={[6, 6, 0, 0]} maxBarSize={22} isAnimationActive={false} />
        <Bar dataKey="revenue" name={String(year)} fill={isDark ? "#C4D600" : "#002187"} radius={[6, 6, 0, 0]} maxBarSize={22} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
});

/** "Este ano" do /vendas/ao-vivo: faturamento do ano até agora, comparativo com o ano passado, mês a mês, lojas e vendedores. */
export const YearView = memo(function YearView({ state, stores, codes, selectedStores, onPickStores, scopeLabel, source, onToggleSource, isDark }: {
  state: YearState;
  /** Só WhatsApp ou só campanhas (null = todas as vendas). */
  source: SaleSource | null;
  onToggleSource: (source: SaleSource) => void;
  /** Lojas do recorte de Estado/Região, com os totais do ano. */
  stores: ReturnType<typeof yearStores>;
  /** Lojas que contam (nenhuma = todas). */
  codes: string[];
  selectedStores: string[];
  onPickStores: (next: string[]) => void;
  scopeLabel: string;
  isDark: boolean;
}) {
  const { snapshot, error, ready, total } = state;
  const summary = useMemo(() => (snapshot ? summarizeYear(snapshot, codes, source) : null), [snapshot, codes, source]);
  const shares = useMemo(() => {
    if (!snapshot) return null;
    const { sales } = summarizeYear(snapshot, codes);
    const share = (value: SaleSource) => {
      const part = summarizeYear(snapshot, codes, value);
      return { revenue: part.sales, orders: part.orders, revenuePct: sales ? (part.sales / sales) * 100 : 0 };
    };
    return { crm: share("crm"), campaign: share("campaign") };
  }, [snapshot, codes]);
  const storeRanking = useMemo(() => (snapshot ? yearStoreLeaders(stores, snapshot.year) : []), [snapshot, stores]);
  const sellerRanking = useMemo(() => (snapshot && summary ? yearSellerLeaders(summary.sellers, snapshot.stores) : []), [snapshot, summary]);

  if (!snapshot || !summary || !shares) {
    return (
      <section className={`${cardClass} grid min-h-[280px] place-items-center p-6 text-center`} aria-live="polite">
        <div className="w-full max-w-sm space-y-3">
          {error ? (
            <p role="alert" className="text-sm font-semibold text-red-600 dark:text-red-400">{error} Tentando de novo...</p>
          ) : (
            <>
              <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#002187] dark:text-[#C4D600]" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">{total ? `Somando o histórico: ${ready} de ${total} meses` : "Carregando o ano..."}</p>
              {total > 0 && (
                <>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10"><div className="h-full rounded-full bg-[#C4D600] transition-[width] duration-700" style={{ width: `${(ready / total) * 100}%` }} /></div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Só demora na primeira vez (cerca de 2 minutos). Depois abre na hora.</p>
                </>
              )}
            </>
          )}
        </div>
      </section>
    );
  }

  const { year } = snapshot;
  const until = `${snapshot.today.slice(8, 10)}/${snapshot.today.slice(5, 7)}`;
  const reach = monthReachPct(summary.revenue, summary.lastFull);
  const elapsed = summary.points.filter((point) => point.status !== "future");
  const best = elapsed.reduce((top, point) => (point.revenue > top.revenue ? point : top), elapsed[0]);
  return (
    <div className="space-y-4">
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">{error} Os números abaixo são da última atualização.</p>}
      <div className="grid min-w-0 gap-4 lg:grid-cols-12">
        <section className="min-w-0 rounded-3xl bg-gradient-to-br from-[#07163B] via-[#0a1d4d] to-[#0D255E] p-4 text-white shadow-xl sm:p-5 lg:col-span-5 lg:p-6">
          <div className="@container min-w-0">
            <p className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-white/70"><BadgeDollarSign className="h-4 w-4 shrink-0 text-[#C4D600]" /><span className="truncate">Faturamento {scopeLabel}de {year}</span></p>
            <p className="mt-1 whitespace-nowrap text-[length:clamp(1.25rem,9.5cqw,3.5rem)] font-extrabold leading-none tabular-nums tracking-tight">{formatMoney(summary.revenue)}</p>
            {summary.returns > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] tabular-nums text-white/75">
                <span className="whitespace-nowrap">Vendas {formatMoney(summary.sales)}</span>
                <span className="whitespace-nowrap font-semibold text-[#F7915E]">− {formatMoney(summary.returns)} em devoluções</span>
                {returnRate(summary.sales, summary.returns) && (
                  <span className="inline-flex items-baseline gap-1 whitespace-nowrap rounded-lg bg-[#F7915E]/15 px-2 py-1 text-[#F7915E] ring-1 ring-[#F7915E]/40" title="Devoluções divididas pelas vendas do período (antes de descontar as devoluções).">
                    <strong className="text-xl font-extrabold leading-none sm:text-2xl">{returnRate(summary.sales, summary.returns)}</strong>
                    <span className="text-[11px] font-semibold">de devolução</span>
                  </span>
                )}
              </div>
            )}
            <p className="mt-1.5 text-xs tabular-nums text-white/70">01/01/{year} a {until}/{year}</p>

            <div className="mt-3 flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-2xl bg-white/[0.07] px-3 py-2 ring-1 ring-white/10">
              <div className="min-w-0">
                <p className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-white/60"><History className="h-3.5 w-3.5 shrink-0" />Mesmo período de {year - 1} (até {until}, {snapshot.cutoff})</p>
                <p className="mt-0.5 text-sm font-bold tabular-nums">{formatMoney(summary.last.revenue)}</p>
                <p className="text-[11px] tabular-nums text-white/60">{summary.revenue >= summary.last.revenue ? "+" : "−"}{formatMoney(Math.abs(summary.revenue - summary.last.revenue))} de diferença</p>
              </div>
              <span className="text-sm"><ChangeBadge current={summary.revenue} previous={summary.last.revenue} dark /></span>
            </div>

            <div className="mt-2 grid grid-cols-2 gap-2">
              {[
                { icon: ShoppingBag, label: "Pedidos", value: summary.orders.toLocaleString("pt-BR"), now: summary.orders, last: summary.last.orders },
                { icon: Receipt, label: "Ticket médio", value: summary.orders ? formatMoney(summary.ticket) : "—", now: summary.ticket, last: summary.last.ticket },
              ].map(({ icon: Icon, label, value, now, last }) => (
                <div key={label} className="min-w-0 rounded-2xl bg-white/[0.07] p-2.5 ring-1 ring-white/10">
                  <p className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-white/60"><Icon className="h-3.5 w-3.5 shrink-0" />{label}</p>
                  <p className="my-0.5 truncate text-base font-bold tabular-nums">{value}</p>
                  <span className="text-[11px]"><ChangeBadge current={now} previous={last} dark /></span>
                </div>
              ))}
              <SourceCards shares={shares} active={source} onToggle={onToggleSource} />
            </div>

            {reach !== null && (
              <div className="mt-3">
                <div className="flex items-center justify-between gap-2 text-[11px] text-white/70">
                  <span className="flex items-center gap-1 font-semibold uppercase tracking-wide"><CalendarDays className="h-3.5 w-3.5 text-[#C4D600]" />Ano cheio de {year - 1}</span>
                  <span className="font-semibold tabular-nums text-white">{formatMoney(summary.lastFull)}</span>
                </div>
                <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-[#C4D600]" style={{ width: `${Math.max(0, Math.min(100, reach))}%` }} /></div>
                <p className="mt-1.5 flex justify-between gap-2 text-[11px] tabular-nums text-white/70">
                  <span className="font-bold text-[#C4D600]">{reach.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% atingido</span>
                  <span>{summary.revenue >= summary.lastFull ? `${year - 1} superado!` : `faltam ${formatMoney(summary.lastFull - summary.revenue)}`}</span>
                </p>
              </div>
            )}
          </div>
        </section>

        <section className={`${cardClass} flex min-w-0 flex-col p-4 lg:col-span-7 lg:p-5`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400"><Activity className="h-4 w-4 text-[#002187]" />Mês a mês</h2>
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#002187] dark:bg-[#C4D600]" />{year}</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-slate-300 dark:bg-slate-500" />{year - 1}</span>
              {best.revenue > 0 && <span>Melhor mês: {best.label} · {axisMoney(best.revenue)}</span>}
            </div>
          </div>
          <div className="h-[260px] min-w-0 lg:h-auto lg:min-h-[280px] lg:flex-1"><MonthsChart points={summary.points} year={year} isDark={isDark} /></div>
        </section>
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-12">
        <section className={`${cardClass} min-w-0 self-start p-4 lg:col-span-7 lg:p-5`}>
          <h2 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400"><History className="h-4 w-4 text-[#002187]" />Comparativo por mês</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs tabular-nums max-sm:[&_td]:px-1 max-sm:[&_th]:px-1 sm:text-sm">
              <thead>
                <tr className="text-[11px] text-slate-500 dark:text-slate-400">
                  <th className="py-2 text-left font-semibold">Mês</th><th className="px-2 font-semibold">{year}</th><th className="px-2 font-semibold">{year - 1}</th><th className="font-semibold">Variação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 whitespace-nowrap dark:divide-white/5">
                {elapsed.map((point) => (
                  <tr key={point.month}>
                    <td className="py-2 text-left font-semibold text-slate-700 dark:text-slate-200">{point.label}{point.status === "current" && <span className="block text-[10px] font-normal text-slate-400">até {until}</span>}</td>
                    <td className="px-2 font-semibold text-[#051647] dark:text-white">{wholeMoney(point.revenue)}</td>
                    <td className="px-2 text-slate-500 dark:text-slate-400">{wholeMoney(point.lastYear)}</td>
                    <td className="text-xs"><ChangeBadge current={point.revenue} previous={point.lastYear} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="whitespace-nowrap border-t border-slate-200 font-bold text-[#051647] dark:border-white/10 dark:text-white">
                  <td className="py-2 text-left">Total</td><td className="px-2">{wholeMoney(summary.revenue)}</td><td className="px-2">{wholeMoney(summary.last.revenue)}</td><td className="text-xs"><ChangeBadge current={summary.revenue} previous={summary.last.revenue} /></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        <aside className="min-w-0 lg:col-span-5">
          <LeaderboardCard
            title="Top lojas do ano" icon={Trophy} kind="store" items={storeRanking} hint="toque para filtrar" activeKeys={selectedStores} emptyText="Sem vendas no ano."
            countLabel={(count) => `${count} ${count === 1 ? "loja ativa" : "lojas ativas"}`}
            onSelect={(key) => onPickStores(selectedStores.includes(key) ? selectedStores.filter((code) => code !== key) : [...selectedStores, key])}
          />
        </aside>
      </div>
      <LeaderboardCard
        title="Top vendedores do ano" icon={Users} kind="seller" items={sellerRanking} hint="toque para ver a loja" emptyText="Sem vendas com vendedor no ano."
        countLabel={(count) => `${count} ${count === 1 ? "consultor" : "consultores"}`}
        onSelect={(key) => onPickStores([key.slice(0, key.indexOf("|"))])}
      />
    </div>
  );
});
