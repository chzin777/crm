"use client";

import { Suspense, useEffect, useState } from "react";
import { CheckCheck, Eye, Loader2, MessageCircleReply, Send, ShoppingBag, TrendingUp } from "lucide-react";
import { CampaignsView } from "@/app/campanhas/campaigns-view";
import { CampaignLeaders } from "@/components/campaigns/CampaignLeaders";
import type { CampaignLeader, CampaignPerformance } from "@/lib/campaign-leaders";

type Overview = {
  campaigns: number;
  funnel: { dispatched: number; delivered: number; read: number; replied: number; converted: number };
  revenue: number;
  orders: number;
  cost: number;
  roi: number | null;
  windowDays: number;
  leaders?: CampaignLeader[];
  ranking?: CampaignPerformance[];
};

const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const int = (value: number) => value.toLocaleString("pt-BR");
const rate = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "—");

/** Funil somado de todas as campanhas e envios em massa, com o retorno em vendas do ERP. */
function CampaignsOverview() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/metrics/campaigns-overview", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as { data?: Overview; error?: string } | null;
        if (!response.ok || !body?.data) throw new Error(body?.error ?? "Não foi possível carregar o resumo.");
        setData(body.data);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Não foi possível carregar o resumo.");
      });
    return () => controller.abort();
  }, []);

  const steps = data
    ? [
        { label: "Enviados", value: data.funnel.dispatched, hint: `${int(data.campaigns)} disparos`, icon: Send },
        { label: "Entregues", value: data.funnel.delivered, hint: rate(data.funnel.delivered, data.funnel.dispatched), icon: CheckCheck },
        { label: "Lidos", value: data.funnel.read, hint: rate(data.funnel.read, data.funnel.delivered), icon: Eye },
        { label: "Responderam", value: data.funnel.replied, hint: rate(data.funnel.replied, data.funnel.delivered), icon: MessageCircleReply },
      ]
    : [];
  const top = Math.max(1, data?.funnel.dispatched ?? 1);

  return (
    <>
    <section aria-label="Funil consolidado" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#07194f]">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Funil de todos os disparos</h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Campanhas e envios pelo pipeline somados. Vendas do ERP contam quando o cliente compra {data?.windowDays ? `até ${data.windowDays} dias depois de receber` : "dentro da janela de conversão"}.
          </p>
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-xs font-medium text-[#9a3d12] dark:text-[#F7915E]">{error}</p>
      ) : !data ? (
        // Carregando: as caixas do funil seguram a altura (sem pulo de layout) e o spinner do CRM fica por cima, centralizado.
        <div className="relative min-w-0" aria-busy="true">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6" aria-hidden>
            {Array.from({ length: 6 }, (_, index) => <div key={index} className="h-20 animate-pulse rounded-xl bg-slate-100/80 sm:h-[6.5rem]" />)}
          </div>
          <div className="absolute inset-0 grid place-items-center rounded-xl bg-white/55 backdrop-blur-[1px]">
            <div className="flex min-w-0 max-w-[90%] flex-col items-center gap-1 rounded-2xl border border-slate-200 bg-white/95 px-5 py-3 text-center shadow-sm">
              {/* Rotação contínua (animate-spin), que segue girando mesmo com "reduzir animações" do sistema ligado. */}
              <div role="status" aria-label="Calculando o funil dos disparos" className="flex min-w-0 items-center gap-3">
                <span className="relative grid h-9 w-9 shrink-0 place-items-center" aria-hidden>
                  <span className="absolute inset-0 animate-spin rounded-full border-[3px] border-slate-200 border-r-[#C4D600] border-t-[#002187] [animation-duration:0.9s]" />
                  <Loader2 className="h-4 w-4 animate-spin text-[#051647] [animation-direction:reverse] [animation-duration:1.4s]" />
                </span>
                <span className="break-words text-xs font-semibold text-[#051647]">Calculando o funil dos disparos...</span>
              </div>
              <p className="break-words text-[11px] text-slate-400">Somando envios, entregas, leituras e vendas no ERP</p>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
          {steps.map((step) => {
            const Icon = step.icon;
            return (
              <article key={step.label} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400"><Icon className="h-3.5 w-3.5" />{step.label}</p>
                <p className="mt-1.5 text-xl font-bold tabular-nums text-slate-900 dark:text-white">{int(step.value)}</p>
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                  <div className="h-full rounded-full bg-[#002187] dark:bg-[#C4D600]" style={{ width: `${Math.round((step.value / top) * 100)}%` }} />
                </div>
                <p className="mt-1 text-[10px] text-slate-400">{step.hint}</p>
              </article>
            );
          })}
          <article className="rounded-xl bg-emerald-50 p-3 dark:bg-emerald-900/20">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"><ShoppingBag className="h-3.5 w-3.5" />Vendas no ERP</p>
            <p className="mt-1.5 text-xl font-bold tabular-nums text-emerald-800 dark:text-emerald-200">{brl(data.revenue)}</p>
            <p className="mt-1 text-[10px] text-emerald-700/80 dark:text-emerald-300/80">{int(data.funnel.converted)} clientes ({int(data.orders)} pedidos) · soma de {int(data.campaigns)} disparos</p>
          </article>
          <article className="rounded-xl bg-[#C4D600]/15 p-3 dark:bg-[#C4D600]/10">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-[#051647] dark:text-[#C4D600]"><TrendingUp className="h-3.5 w-3.5" />ROI</p>
            <p className="mt-1.5 text-xl font-bold tabular-nums text-[#051647] dark:text-white">
              {`${((data.roi ?? 0) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%`}
            </p>
            <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">Custo Meta {data.cost.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</p>
          </article>
        </div>
      )}
    </section>
    {data && <CampaignLeaders leaders={data.leaders ?? []} ranking={data.ranking ?? []} windowDays={data.windowDays} />}
    </>
  );
}

/** Tela única de campanhas: cada campanha é um envio em massa (criação, disparo, acompanhamento ao vivo e retorno em vendas). */
export default function CampanhasPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Campanhas</h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Crie e dispare envios em massa, acompanhe o progresso ao vivo e o retorno em vendas.</p>
      </div>

      <CampaignsOverview />

      {/* A lista lê a página da URL (?page=): exige Suspense no App Router. */}
      <Suspense fallback={null}>
        <CampaignsView />
      </Suspense>
    </div>
  );
}
