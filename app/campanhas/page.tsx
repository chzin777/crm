"use client";

import { Suspense, useEffect, useState } from "react";
import { ArrowDownRight, ArrowUpRight, CheckCheck, Columns3, Eye, Loader2, MessageCircleReply, Receipt, Send, ShoppingBag, TrendingUp } from "lucide-react";
import { CampaignsView } from "@/app/campanhas/campaigns-view";
import { CampaignLeaders } from "@/components/campaigns/CampaignLeaders";
import { CampaignCompareDialog } from "@/components/campaigns/CampaignCompareDialog";
import { SegmentedControl } from "@/components/dashboard/DashboardKit";
import type { CampaignsOverview as Overview, OverviewPeriod, PeriodTotals } from "@/lib/campaign-overview";

const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const int = (value: number) => value.toLocaleString("pt-BR");
const ratio = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : null);
const rate = (part: number, whole: number) => {
  const value = ratio(part, whole);
  return value === null ? "—" : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
};

const PERIODS: { value: OverviewPeriod; label: string; title: string }[] = [
  { value: "30", label: "30 dias", title: "Disparos com o primeiro envio nos últimos 30 dias" },
  { value: "90", label: "90 dias", title: "Disparos com o primeiro envio nos últimos 90 dias" },
  { value: "all", label: "Tudo", title: "Todos os disparos" },
];

/**
 * Variação contra o período anterior: taxas em pontos percentuais (p.p.), valores em %.
 * `lowerIsBetter` inverte a cor (ex.: custo por venda caindo é bom).
 */
function Delta({ current, previous, kind, lowerIsBetter = false, label }: { current: number | null; previous: number | null; kind: "pp" | "pct"; lowerIsBetter?: boolean; label: string }) {
  if (current === null || previous === null) return null;
  const diff = kind === "pp" ? current - previous : previous !== 0 ? ((current - previous) / Math.abs(previous)) * 100 : null;
  if (diff === null || !Number.isFinite(diff) || Math.abs(diff) < 0.05) return <span className="text-[10px] text-slate-400" title={label}>= {label}</span>;
  const up = diff > 0;
  const good = lowerIsBetter ? !up : up;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  const text = `${up ? "+" : "−"}${Math.abs(diff).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}${kind === "pp" ? " p.p." : "%"}`;
  return (
    <span title={`${text} ${label}`} className={`inline-flex items-center gap-0.5 whitespace-nowrap text-[10px] font-semibold ${good ? "text-emerald-600 dark:text-emerald-400" : "text-[#9a3d12] dark:text-[#F7915E]"}`}>
      <Icon className="h-3 w-3 shrink-0" />{text}
    </span>
  );
}

type Card = {
  key: string;
  label: string;
  value: string;
  hint: string;
  icon: typeof Send;
  bar?: number;
  tone?: "sales" | "roi";
  delta?: { current: number | null; previous: number | null; kind: "pp" | "pct"; lowerIsBetter?: boolean };
};

function cardsOf(data: PeriodTotals, previous: PeriodTotals | null): Card[] {
  const top = Math.max(1, data.funnel.dispatched);
  const roiPct = data.roi === null ? null : data.roi * 100;
  return [
    { key: "sent", label: "Enviados", value: int(data.funnel.dispatched), hint: `${int(data.campaigns)} disparos`, icon: Send, bar: 100, delta: { current: data.funnel.dispatched, previous: previous?.funnel.dispatched ?? null, kind: "pct" } },
    { key: "delivered", label: "Entregues", value: rate(data.funnel.delivered, data.funnel.dispatched), hint: `${int(data.funnel.delivered)} mensagens`, icon: CheckCheck, bar: (data.funnel.delivered / top) * 100, delta: { current: ratio(data.funnel.delivered, data.funnel.dispatched), previous: previous ? ratio(previous.funnel.delivered, previous.funnel.dispatched) : null, kind: "pp" } },
    { key: "read", label: "Lidos", value: rate(data.funnel.read, data.funnel.delivered), hint: `${int(data.funnel.read)} dos entregues`, icon: Eye, bar: (data.funnel.read / top) * 100, delta: { current: ratio(data.funnel.read, data.funnel.delivered), previous: previous ? ratio(previous.funnel.read, previous.funnel.delivered) : null, kind: "pp" } },
    { key: "replied", label: "Responderam", value: rate(data.funnel.replied, data.funnel.delivered), hint: `${int(data.funnel.replied)} dos entregues`, icon: MessageCircleReply, bar: (data.funnel.replied / top) * 100, delta: { current: ratio(data.funnel.replied, data.funnel.delivered), previous: previous ? ratio(previous.funnel.replied, previous.funnel.delivered) : null, kind: "pp" } },
    { key: "sales", label: "Vendas no ERP", value: brl(data.revenue), hint: `${int(data.funnel.converted)} clientes · ${int(data.orders)} pedidos`, icon: ShoppingBag, tone: "sales", delta: { current: data.revenue, previous: previous?.revenue ?? null, kind: "pct" } },
    { key: "cpo", label: "Custo por venda", value: data.costPerOrder === null ? "—" : brl(data.costPerOrder), hint: `Custo Meta ${brl(data.cost)}`, icon: Receipt, delta: { current: data.costPerOrder, previous: previous?.costPerOrder ?? null, kind: "pct", lowerIsBetter: true } },
    { key: "roi", label: "ROI", value: roiPct === null ? "—" : `${roiPct.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%`, hint: "(vendas − custo) ÷ custo", icon: TrendingUp, tone: "roi", delta: { current: roiPct, previous: previous?.roi === null || previous?.roi === undefined ? null : previous.roi * 100, kind: "pp" } },
  ];
}

/** Resumo dos disparos do período (funil em %, vendas do ERP, custo por venda e ROI) contra o período anterior. */
function CampaignsOverview({ period, onPeriodChange, data, error, loading, onCompare }: { period: OverviewPeriod; onPeriodChange: (period: OverviewPeriod) => void; data: Overview | null; error: string; loading: boolean; onCompare: () => void }) {
  const previousLabel = period === "all" ? "" : `vs ${period} dias anteriores`;
  const cards = data ? cardsOf(data, data.previous) : [];

  return (
    <>
    <section aria-label="Resultados dos disparos" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-[#07194f]">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Resultados dos disparos</h2>
          <p className="mt-0.5 break-words text-xs text-slate-500 dark:text-slate-400">
            Campanhas e envios pelo pipeline somados. Vendas do ERP contam quando o cliente compra {data?.windowDays ? `até ${data.windowDays} dias depois de receber` : "dentro da janela de conversão"}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl label="Período" value={period} options={PERIODS} onChange={onPeriodChange} />
          <button type="button" disabled={!data || data.results.length < 2} onClick={onCompare} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
            <Columns3 className="h-4 w-4" />Comparar
          </button>
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-xs font-medium text-[#9a3d12] dark:text-[#F7915E]">{error}</p>
      ) : !data ? (
        // Carregando: as caixas seguram a altura (sem pulo de layout) e o spinner do CRM fica por cima, centralizado.
        <div className="relative min-w-0" aria-busy="true">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-7" aria-hidden>
            {Array.from({ length: 7 }, (_, index) => <div key={index} className="h-24 animate-pulse rounded-xl bg-slate-100/80 sm:h-28" />)}
          </div>
          <div className="absolute inset-0 grid place-items-center rounded-xl bg-white/55 backdrop-blur-[1px]">
            <div className="flex min-w-0 max-w-[90%] flex-col items-center gap-1 rounded-2xl border border-slate-200 bg-white/95 px-5 py-3 text-center shadow-sm">
              {/* Rotação contínua (animate-spin), que segue girando mesmo com "reduzir animações" do sistema ligado. */}
              <div role="status" aria-label="Calculando os resultados dos disparos" className="flex min-w-0 items-center gap-3">
                <span className="relative grid h-9 w-9 shrink-0 place-items-center" aria-hidden>
                  <span className="absolute inset-0 animate-spin rounded-full border-[3px] border-slate-200 border-r-[#C4D600] border-t-[#002187] [animation-duration:0.9s]" />
                  <Loader2 className="h-4 w-4 animate-spin text-[#051647] [animation-direction:reverse] [animation-duration:1.4s]" />
                </span>
                <span className="break-words text-xs font-semibold text-[#051647]">Calculando os resultados...</span>
              </div>
              <p className="break-words text-[11px] text-slate-400">Somando envios, entregas, leituras e vendas no ERP</p>
            </div>
          </div>
        </div>
      ) : (
        <div className={`grid grid-cols-2 gap-3 transition-opacity sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-7 ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
          {cards.map((card) => {
            const Icon = card.icon;
            const box = card.tone === "sales" ? "bg-emerald-50 dark:bg-emerald-900/20" : card.tone === "roi" ? "bg-[#C4D600]/15 dark:bg-[#C4D600]/10" : "bg-slate-50 dark:bg-slate-800/50";
            const labelTone = card.tone === "sales" ? "text-emerald-700 dark:text-emerald-300" : card.tone === "roi" ? "text-[#051647] dark:text-[#C4D600]" : "text-slate-500 dark:text-slate-400";
            const valueTone = card.tone === "sales" ? "text-emerald-800 dark:text-emerald-200" : card.tone === "roi" ? "text-[#051647] dark:text-white" : "text-slate-900 dark:text-white";
            return (
              <article key={card.key} className={`min-w-0 rounded-xl p-3 ${box}`}>
                <p className={`flex min-w-0 items-center gap-1.5 text-[11px] font-semibold ${labelTone}`}><Icon className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{card.label}</span></p>
                <p className={`mt-1.5 whitespace-nowrap text-lg font-bold tabular-nums sm:text-xl ${valueTone}`}>{card.value}</p>
                {card.bar !== undefined && (
                  <div className="mt-2 h-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                    <div className="h-full rounded-full bg-[#002187] dark:bg-[#C4D600]" style={{ width: `${Math.min(100, Math.round(card.bar))}%` }} />
                  </div>
                )}
                <p className="mt-1 truncate text-[10px] text-slate-400" title={card.hint}>{card.hint}</p>
                {card.delta && previousLabel && <Delta {...card.delta} label={previousLabel} />}
              </article>
            );
          })}
        </div>
      )}
    </section>
    {data && <CampaignLeaders leaders={data.leaders ?? []} ranking={data.ranking ?? []} windowDays={data.windowDays} />}
    </>
  );
}

/** Tela única de campanhas: cada campanha é um envio em massa (criação, disparo, acompanhamento ao vivo e retorno em vendas). */
export default function CampanhasPage() {
  const [period, setPeriod] = useState<OverviewPeriod>("30");
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [comparing, setComparing] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- marca o carregamento do período escolhido
    setLoading(true);
    fetch(`/api/metrics/campaigns-overview?period=${period}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as { data?: Overview; error?: string } | null;
        if (!response.ok || !body?.data) throw new Error(body?.error ?? "Não foi possível carregar o resumo.");
        setData(body.data);
        setError("");
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Não foi possível carregar o resumo.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [period]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Campanhas</h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Crie e dispare envios em massa, acompanhe o progresso ao vivo e o retorno em vendas.</p>
      </div>

      <CampaignsOverview period={period} onPeriodChange={setPeriod} data={data} error={error} loading={loading} onCompare={() => setComparing(true)} />

      {/* A lista lê a página da URL (?page=): exige Suspense no App Router. */}
      <Suspense fallback={null}>
        <CampaignsView results={data?.results} />
      </Suspense>

      {comparing && data && <CampaignCompareDialog results={data.results} onClose={() => setComparing(false)} />}
    </div>
  );
}
