"use client";

import { useEffect, useState } from "react";
import { BadgeCheck, Filter, Gift, Link2, MousePointerClick, Percent, ShoppingBag, Users } from "lucide-react";
import { FilterSelect, KpiCard, KpiSkeleton, cardClass } from "@/components/dashboard/DashboardKit";
import { useToast } from "@/components/ToastProvider";
import { api } from "@/components/brasil-points/shared";
import { FUNNEL_STEPS, STATUS_LABELS, stepIndex } from "@/lib/referrals/shared";
import type { Campaign, Summary } from "@/components/referrals/types";

const n = (value: number) => value.toLocaleString("pt-BR");

/** KPIs do programa e funil (cliques, leads, compra, prêmio e resgate). */
export function OverviewTab({ campaigns }: { campaigns: Campaign[] }) {
  const toast = useToast();
  const [campaignId, setCampaignId] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);

  useEffect(() => {
    let active = true;
    api<Summary>(`/api/indicacoes/summary${campaignId ? `?campaignId=${encodeURIComponent(campaignId)}` : ""}`)
      .then((data) => { if (active) setSummary(data); })
      .catch((error: Error) => toast.error("Indicações", error.message));
    return () => { active = false; };
  }, [campaignId, toast]);

  // Funil acumulado: quem chegou em cada etapa (ou além dela).
  const reached = (step: number) => Object.entries(summary?.statusCounts ?? {}).filter(([status]) => stepIndex(status) >= step).reduce((sum, [, count]) => sum + count, 0);
  const funnel = summary ? [{ label: "Cliques no link", value: summary.clicks }, ...FUNNEL_STEPS.slice(1).map((status, index) => ({ label: STATUS_LABELS[status], value: reached(index + 1) }))] : [];
  const top = Math.max(1, ...funnel.map((row) => row.value));

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <FilterSelect icon={Filter} label="Campanha" allLabel="Todas as campanhas" value={campaignId} onChange={setCampaignId} options={campaigns.map((item) => ({ value: item.id, label: item.name }))} />
      </div>
      <div className="grid min-w-0 grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-7">
        {!summary ? Array.from({ length: 7 }, (_, index) => <KpiSkeleton key={index} />) : (
          <>
            <KpiCard icon={Link2} label="Links gerados" value={n(summary.links)} hint="Clientes com link de indicação" tone="indigo" />
            <KpiCard icon={MousePointerClick} label="Cliques" value={n(summary.clicks)} hint="Aberturas do link (robôs de pré-visualização não contam)" tone="sky" />
            <KpiCard icon={Users} label="Leads" value={n(summary.leads)} hint="Indicados que chegaram no WhatsApp com o código" tone="violet" />
            <KpiCard icon={ShoppingBag} label="Compras" value={n(summary.converted)} hint="Compras validadas no VMSet" tone="emerald" />
            <KpiCard icon={Percent} label="Conversão" value={`${(summary.conversionRate * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`} hint="Compras validadas dividido por leads" tone="emerald" />
            <KpiCard icon={Gift} label="Prêmios pendentes" value={n(summary.pendingRewards)} hint="Liberados e ainda não resgatados (indicador e indicado)" tone="amber" />
            <KpiCard icon={BadgeCheck} label="Prêmios resgatados" value={n(summary.redeemedRewards)} hint="Baixas registradas" tone="slate" />
          </>
        )}
      </div>
      <section className={`${cardClass} min-w-0 p-4`}>
        <h2 className="text-sm font-bold text-[#051647] dark:text-white">Funil da indicação</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">Quantas indicações chegaram a cada etapa.</p>
        <ul className="mt-4 space-y-2.5">
          {funnel.map((row) => (
            <li key={row.label} className="grid min-w-0 grid-cols-[minmax(0,8rem)_1fr_auto] items-center gap-3 text-xs sm:grid-cols-[12rem_1fr_auto]">
              <span className="truncate font-medium text-slate-600 dark:text-slate-300">{row.label}</span>
              <span className="h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10"><span className="block h-full rounded-full bg-[#002187] dark:bg-[#C4D600]" style={{ width: `${(row.value / top) * 100}%` }} /></span>
              <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-100">{n(row.value)}</span>
            </li>
          ))}
        </ul>
        {summary && (
          <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">Expiradas: <b>{n(summary.statusCounts.EXPIRADO ?? 0)}</b> · Canceladas (inclui autoindicação bloqueada): <b>{n(summary.statusCounts.CANCELADO ?? 0)}</b></p>
        )}
      </section>
    </div>
  );
}
