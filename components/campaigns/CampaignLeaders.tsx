"use client";

import { useState } from "react";
import { CheckCheck, Eye, MessageCircleReply, ShoppingBag, Trophy, Wallet, type LucideIcon } from "lucide-react";
import { percentOf, rankCampaigns, type CampaignLeader, type CampaignPerformance, type LeaderMetric } from "@/lib/campaign-leaders";

const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const int = (value: number) => value.toLocaleString("pt-BR");
const pct = (value: number | null) => (value === null ? "—" : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);

type MetricDef = {
  title: string;
  icon: LucideIcon;
  /** Valor principal formatado ("12 pedidos", "R$ 3.400,00"). */
  format: (value: number) => string;
  /** Taxa da campanha (base: entregues ou enviados); null nas métricas de venda. */
  rate: ((row: CampaignPerformance) => number | null) | null;
  rateLabel: string;
  /** Contexto nas métricas de venda: faturamento de quem mais vendeu e pedidos de quem mais faturou. */
  secondary?: (row: Pick<CampaignPerformance, "orders" | "revenue">) => string;
  empty: string;
};

const METRICS: Record<LeaderMetric, MetricDef> = {
  orders: { title: "Mais vendeu", icon: ShoppingBag, format: (value) => `${int(value)} ${value === 1 ? "pedido" : "pedidos"}`, rate: null, rateLabel: "", secondary: (row) => brl(row.revenue), empty: "Nenhuma venda atribuída ainda" },
  revenue: { title: "Mais faturou", icon: Wallet, format: brl, rate: null, rateLabel: "", secondary: (row) => `${int(row.orders)} ${row.orders === 1 ? "pedido" : "pedidos"}`, empty: "Nenhum faturamento atribuído ainda" },
  replied: { title: "Mais respondida", icon: MessageCircleReply, format: (value) => `${int(value)} ${value === 1 ? "resposta" : "respostas"}`, rate: (row) => percentOf(row.replied, row.delivered), rateLabel: "dos entregues", empty: "Nenhuma resposta ainda" },
  read: { title: "Mais lida", icon: Eye, format: (value) => `${int(value)} ${value === 1 ? "leitura" : "leituras"}`, rate: (row) => percentOf(row.read, row.delivered), rateLabel: "dos entregues", empty: "Nenhuma leitura ainda" },
  delivered: { title: "Mais entregue", icon: CheckCheck, format: (value) => `${int(value)} ${value === 1 ? "entrega" : "entregas"}`, rate: (row) => percentOf(row.delivered, row.dispatched), rateLabel: "dos enviados", empty: "Nenhuma entrega ainda" },
};

const ORDER: LeaderMetric[] = ["orders", "revenue", "replied", "read", "delivered"];
const TOP = 5;

/**
 * Campeãs dos disparos: um card por pergunta (vendeu, faturou, respondida, lida, entregue) com a campanha líder;
 * o card escolhido abre logo abaixo o top 5 daquela métrica para comparar.
 */
export function CampaignLeaders({ leaders, ranking, windowDays }: { leaders: CampaignLeader[]; ranking: CampaignPerformance[]; windowDays: number }) {
  const [metric, setMetric] = useState<LeaderMetric>("orders");
  const byMetric = new Map(leaders.map((leader) => [leader.metric, leader]));
  const def = METRICS[metric];
  const top = rankCampaigns(ranking, metric).slice(0, TOP);
  const max = Math.max(1, top[0]?.[metric] ?? 1);

  return (
    <section aria-label="Campeãs dos disparos" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#07194f]">
      <div className="mb-4 min-w-0">
        <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white"><Trophy className="h-4 w-4 shrink-0 text-[#F7915E]" />Campeãs dos disparos</h2>
        <p className="mt-0.5 break-words text-xs text-slate-500 dark:text-slate-400">
          A campanha líder em cada resultado, em números absolutos. Vendas contam quando o cliente compra até {windowDays || "—"} dias depois de receber. Toque num card para ver o top {TOP}.
        </p>
      </div>

      <div role="group" aria-label="Escolha a métrica do comparativo" className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {ORDER.map((key) => {
          const item = METRICS[key];
          const Icon = item.icon;
          const winner = byMetric.get(key)?.winner ?? null;
          const winnerRow = winner ? ranking.find((row) => row.id === winner.id) : undefined;
          const runnerUp = byMetric.get(key)?.runnerUp ?? null;
          const active = key === metric;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => setMetric(key)}
              className={`flex min-w-0 cursor-pointer flex-col rounded-xl border p-3 text-left transition-colors ${
                active ? "border-[#002187] bg-[#002187]/[0.04] ring-1 ring-[#002187]" : "border-slate-200 bg-slate-50 hover:border-slate-300 hover:bg-white"
              }`}
            >
              <span className="flex items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold text-slate-500">
                <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? "text-[#002187]" : ""}`} />{item.title}
              </span>
              {winner ? (
                <>
                  <span title={winner.name} className="mt-1.5 line-clamp-2 min-h-[2lh] break-words text-sm font-bold leading-snug text-[#051647]">{winner.name}</span>
                  <span className="mt-1 whitespace-nowrap text-lg font-bold tabular-nums text-slate-900">{item.format(winner.value)}</span>
                  <span className="mt-0.5 truncate text-[10px] text-slate-500">
                    {winner.rate !== null ? `${pct(winner.rate)} ${item.rateLabel} · ` : item.secondary && winnerRow ? `${item.secondary(winnerRow)} · ` : ""}{winner.origin}
                  </span>
                  <span title={runnerUp?.name} className="mt-1.5 truncate border-t border-slate-200 pt-1.5 text-[10px] text-slate-400">
                    {runnerUp ? `2º ${runnerUp.name} · ${item.format(runnerUp.value)}` : "Sem segunda colocada"}
                  </span>
                </>
              ) : (
                <span className="mt-1.5 break-words text-xs text-slate-400">{item.empty}</span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-4 min-w-0">
        <h3 className="text-xs font-bold text-slate-700">Top {TOP} · {def.title.toLocaleLowerCase("pt-BR")}</h3>
        {top.length === 0 ? (
          <p className="mt-2 text-xs text-slate-400">{def.empty}.</p>
        ) : (
          <ol className="mt-2 space-y-1.5">
            {top.map((row, index) => {
              const value = row[metric];
              const rate = def.rate?.(row) ?? null;
              return (
                <li key={row.id} className="grid min-w-0 grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 text-xs">
                  <span className={`text-center font-bold tabular-nums ${index === 0 ? "text-[#F7915E]" : "text-slate-400"}`}>{index + 1}</span>
                  <span className="min-w-0">
                    <span title={row.name} className="block truncate font-medium text-slate-800">{row.name}</span>
                    <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                      <span className="block h-full rounded-full bg-[#002187]" style={{ width: `${Math.max(2, Math.round((value / max) * 100))}%` }} />
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block whitespace-nowrap font-bold tabular-nums text-slate-900">{def.format(value)}</span>
                    <span className="block whitespace-nowrap text-[10px] tabular-nums text-slate-400">{def.rate ? `${pct(rate)} ${def.rateLabel}` : def.secondary?.(row)}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
