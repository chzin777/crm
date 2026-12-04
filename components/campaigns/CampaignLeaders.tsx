"use client";

import { useState } from "react";
import { CheckCheck, Eye, Medal, MessageCircleReply, ShoppingBag, Trophy, Wallet, type LucideIcon } from "lucide-react";
import { percentOf, rankCampaigns, type CampaignLeader, type CampaignPerformance, type LeaderMetric } from "@/lib/campaign-leaders";

const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const int = (value: number) => value.toLocaleString("pt-BR");
const pct = (value: number | null) => (value === null ? "—" : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);
const plural = (value: number, one: string, many: string) => (value === 1 ? one : many);

type Accent = {
  /** Chip do ícone. */
  chip: string;
  /** Faixa superior do card e preenchimento da barra. */
  bar: string;
  /** Anel/borda do card selecionado. */
  ring: string;
};

type MetricDef = {
  title: string;
  icon: LucideIcon;
  accent: Accent;
  /** Número principal ("15", "R$ 5.400,00") e a unidade ao lado ("pedidos"). */
  value: (value: number) => string;
  unit: (value: number) => string;
  /** Valor completo para a 2ª colocada e o top 5 ("15 pedidos"). */
  format: (value: number) => string;
  /** Taxa da campanha (base: entregues ou enviados); null nas métricas de venda. */
  rate: ((row: CampaignPerformance) => number | null) | null;
  rateLabel: string;
  /** Contexto nas métricas de venda: faturamento de quem mais vendeu e pedidos de quem mais faturou. */
  secondary?: (row: Pick<CampaignPerformance, "orders" | "revenue">) => string;
  empty: string;
};

const ACCENTS = {
  navy: { chip: "bg-[#002187]/10 text-[#002187]", bar: "from-[#002187] to-[#3d5fd9]", ring: "border-[#002187] ring-[#002187]/15" },
  green: { chip: "bg-emerald-500/10 text-emerald-700", bar: "from-emerald-600 to-emerald-400", ring: "border-emerald-600 ring-emerald-600/15" },
  orange: { chip: "bg-[#F7915E]/15 text-[#b4521f]", bar: "from-[#e8763f] to-[#F7915E]", ring: "border-[#e8763f] ring-[#F7915E]/20" },
  sky: { chip: "bg-sky-500/10 text-sky-700", bar: "from-sky-600 to-sky-400", ring: "border-sky-600 ring-sky-600/15" },
  lime: { chip: "bg-[#C4D600]/25 text-[#4d5600]", bar: "from-[#9fae00] to-[#C4D600]", ring: "border-[#9fae00] ring-[#C4D600]/30" },
} satisfies Record<string, Accent>;

const count = (one: string, many: string) => ({
  value: int,
  unit: (value: number) => plural(value, one, many),
  format: (value: number) => `${int(value)} ${plural(value, one, many)}`,
});

const METRICS: Record<LeaderMetric, MetricDef> = {
  orders: { title: "Mais vendeu", icon: ShoppingBag, accent: ACCENTS.navy, ...count("pedido", "pedidos"), rate: null, rateLabel: "", secondary: (row) => brl(row.revenue), empty: "Nenhuma venda atribuída ainda" },
  revenue: { title: "Mais faturou", icon: Wallet, accent: ACCENTS.green, value: brl, unit: () => "", format: brl, rate: null, rateLabel: "", secondary: (row) => `${int(row.orders)} ${plural(row.orders, "pedido", "pedidos")}`, empty: "Nenhum faturamento atribuído ainda" },
  replied: { title: "Mais respondida", icon: MessageCircleReply, accent: ACCENTS.orange, ...count("resposta", "respostas"), rate: (row) => percentOf(row.replied, row.delivered), rateLabel: "dos entregues", empty: "Nenhuma resposta ainda" },
  read: { title: "Mais lida", icon: Eye, accent: ACCENTS.sky, ...count("leitura", "leituras"), rate: (row) => percentOf(row.read, row.delivered), rateLabel: "dos entregues", empty: "Nenhuma leitura ainda" },
  delivered: { title: "Mais entregue", icon: CheckCheck, accent: ACCENTS.lime, ...count("entrega", "entregas"), rate: (row) => percentOf(row.delivered, row.dispatched), rateLabel: "dos enviados", empty: "Nenhuma entrega ainda" },
};

const ORDER: LeaderMetric[] = ["orders", "revenue", "replied", "read", "delivered"];
const TOP = 5;
/** Posições 1 a 3 com a paleta oficial (mesma convenção do ranking de atendentes); demais neutras. */
const POSITION_BADGE = ["bg-[#C4D600] text-[#051647]", "bg-[#002187] text-white", "bg-[#F7915E] text-white"];

/**
 * Campeãs dos disparos: um card por pergunta (vendeu, faturou, respondida, lida, entregue) com a campanha líder;
 * o card escolhido abre logo abaixo o top 5 daquela métrica para comparar.
 */
export function CampaignLeaders({ leaders, ranking, windowDays }: { leaders: CampaignLeader[]; ranking: CampaignPerformance[]; windowDays: number }) {
  const [metric, setMetric] = useState<LeaderMetric>("orders");
  const byMetric = new Map(leaders.map((leader) => [leader.metric, leader]));
  const def = METRICS[metric];
  const ActiveIcon = def.icon;
  const top = rankCampaigns(ranking, metric).slice(0, TOP);
  const max = Math.max(1, top[0]?.[metric] ?? 1);

  return (
    <section aria-label="Campeãs dos disparos" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
      <div className="mb-4 flex min-w-0 items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#F7915E] to-[#e8763f] text-white shadow-sm shadow-[#F7915E]/30">
          <Trophy className="h-4.5 w-4.5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-[#051647]">Campeãs dos disparos</h2>
          <p className="mt-0.5 break-words text-xs text-slate-500">
            Líder de cada resultado em números absolutos · vendas até {windowDays || "—"} dias após o envio · toque num card para ver o top {TOP}
          </p>
        </div>
      </div>

      {/* Celular: carrossel horizontal (não empilha 5 cards altos); a partir de sm vira grade. */}
      <div
        role="group"
        aria-label="Escolha a métrica do comparativo"
        className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3 xl:grid-cols-5"
      >
        {ORDER.map((key) => {
          const item = METRICS[key];
          const Icon = item.icon;
          const leader = byMetric.get(key);
          const winner = leader?.winner ?? null;
          const runnerUp = leader?.runnerUp ?? null;
          const winnerRow = winner ? ranking.find((row) => row.id === winner.id) : undefined;
          const active = key === metric;
          const context = winner?.rate != null ? `${pct(winner.rate)} ${item.rateLabel}` : item.secondary && winnerRow ? item.secondary(winnerRow) : "";
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => setMetric(key)}
              className={`group relative flex w-[78%] min-w-0 shrink-0 snap-start cursor-pointer flex-col overflow-hidden rounded-xl border bg-white p-3.5 pt-4 text-left transition-all sm:w-auto ${
                active ? `${item.accent.ring} shadow-md ring-4` : "border-slate-200 shadow-xs hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md"
              }`}
            >
              <span aria-hidden className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${item.accent.bar} transition-opacity ${active ? "opacity-100" : "opacity-40 group-hover:opacity-70"}`} />
              <span className="flex min-w-0 items-center gap-2">
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md ${item.accent.chip}`}><Icon className="h-3.5 w-3.5" aria-hidden /></span>
                <span className="min-w-0 truncate text-xs font-semibold text-slate-600">{item.title}</span>
              </span>
              {winner ? (
                <>
                  <span title={winner.name} className="mt-3 line-clamp-2 min-h-[2lh] break-words text-[13px] font-semibold leading-snug text-[#051647]">{winner.name}</span>
                  <span className="mt-2 flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                    <span className="whitespace-nowrap text-xl font-bold tabular-nums tracking-tight text-slate-900">{item.value(winner.value)}</span>
                    {item.unit(winner.value) && <span className="whitespace-nowrap text-xs font-medium text-slate-500">{item.unit(winner.value)}</span>}
                  </span>
                  {context && <span className="mt-0.5 truncate text-[11px] tabular-nums text-slate-500">{context}</span>}
                  <span title={runnerUp ? `2º lugar: ${runnerUp.name}` : undefined} className="mt-3 block min-w-0 border-t border-dashed border-slate-200 pt-2 text-[11px] leading-snug text-slate-400">
                    {runnerUp ? (
                      <>
                        <span className="block truncate"><span className="font-semibold text-slate-500">2º</span> {runnerUp.name}</span>
                        <span className="block whitespace-nowrap tabular-nums">{item.format(runnerUp.value)}</span>
                      </>
                    ) : "Sem segunda colocada"}
                  </span>
                </>
              ) : (
                <span className="mt-3 flex flex-1 items-center break-words text-xs text-slate-400">{item.empty}</span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-4 min-w-0 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 sm:p-4">
        <h3 className="flex min-w-0 items-center gap-2 text-xs font-bold text-[#051647]">
          <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md ${def.accent.chip}`}><ActiveIcon className="h-3.5 w-3.5" aria-hidden /></span>
          <span className="truncate">Top {TOP} · {def.title.toLocaleLowerCase("pt-BR")}</span>
        </h3>
        {top.length === 0 ? (
          <p className="mt-3 text-xs text-slate-400">{def.empty}.</p>
        ) : (
          <ol className="mt-2.5 space-y-1">
            {top.map((row, index) => {
              const value = row[metric];
              const rate = def.rate?.(row) ?? null;
              const first = index === 0;
              return (
                <li
                  key={row.id}
                  className={`grid min-w-0 grid-cols-[1.75rem_minmax(0,1fr)] items-center gap-x-3 rounded-lg px-2 py-1.5 sm:grid-cols-[1.75rem_minmax(0,1fr)_auto] ${first ? "bg-white shadow-xs ring-1 ring-slate-200/80" : ""}`}
                >
                  <span
                    aria-label={`${index + 1}º lugar`}
                    className={`row-span-2 grid h-6 w-6 self-start place-items-center rounded-full text-[11px] font-bold tabular-nums sm:row-span-1 sm:self-center ${POSITION_BADGE[index] ?? "bg-slate-200/80 text-slate-500"}`}
                  >
                    {first ? <Medal className="h-3.5 w-3.5" aria-hidden /> : index + 1}
                  </span>
                  <span className="min-w-0">
                    <span title={row.name} className={`line-clamp-2 break-words text-xs sm:line-clamp-1 ${first ? "font-semibold text-[#051647]" : "font-medium text-slate-700"}`}>{row.name}</span>
                    <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-slate-200/70" aria-hidden>
                      <span
                        className={`block h-full rounded-full bg-gradient-to-r ${def.accent.bar} transition-[width] duration-500 ${first ? "" : "opacity-60"}`}
                        style={{ width: `${Math.max(3, Math.round((value / max) * 100))}%` }}
                      />
                    </span>
                  </span>
                  {/* Celular: valores numa linha abaixo do nome (o nome usa a largura toda); sm+: coluna alinhada à direita. */}
                  <span className="col-start-2 mt-1 flex min-w-0 flex-wrap items-baseline gap-x-1.5 sm:col-start-3 sm:mt-0 sm:block sm:min-w-[5.5rem] sm:text-right">
                    <span className={`whitespace-nowrap text-xs tabular-nums sm:block ${first ? "font-bold text-slate-900" : "font-semibold text-slate-700"}`}>{def.format(value)}</span>
                    <span className="whitespace-nowrap text-[10px] tabular-nums text-slate-400 sm:block">{def.rate ? `${pct(rate)} ${def.rateLabel}` : def.secondary?.(row)}</span>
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
