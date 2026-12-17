"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Check, Filter, Gift, Link2, MessageSquare, ShoppingBag } from "lucide-react";
import { FilterSelect, KpiCard, KpiSkeleton, cardClass } from "@/components/dashboard/DashboardKit";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useToast } from "@/components/ToastProvider";
import { usePermissions } from "@/hooks/usePermissions";
import { api, ghostButton, primaryButton } from "@/components/brasil-points/shared";
import { FUNNEL_STEPS, STATUS_LABELS, stepIndex } from "@/lib/referrals/shared";
import { isLiveNow, type Campaign, type GoToTab, type Summary } from "@/components/referrals/types";

const n = (value: number) => value.toLocaleString("pt-BR");

type GuideStep = { title: string; text: string; status: string; done: boolean; action: string | null; onClick: () => void };

/** Passo a passo: mostra o que já foi feito e destaca o que fazer agora. */
function Guide({ steps, current }: { steps: GuideStep[]; current: number }) {
  return (
    <ol className="grid min-w-0 gap-3 lg:grid-cols-3">
      {steps.map((step, index) => {
        const active = index === current;
        return (
          <li key={step.title} aria-current={active ? "step" : undefined} className={`${cardClass} flex min-w-0 flex-col gap-3 p-4 ${active ? "ring-2 ring-[#C4D600]" : ""}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold ${active || step.done ? "bg-[#C4D600] text-[#051647]" : "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-300"}`}>{step.done && !active ? <Check className="h-4 w-4" aria-label="Feito" /> : index + 1}</span>
              {active && <span className="rounded-full bg-[#C4D600]/30 px-2 py-0.5 text-[11px] font-semibold text-[#051647] dark:text-[#C4D600]">Faça agora</span>}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-bold text-[#051647] dark:text-white">{step.title}</h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{step.text}</p>
              <p className="mt-2 break-words text-xs font-semibold text-slate-500 dark:text-slate-400">{step.status}</p>
            </div>
            {step.action && <button type="button" onClick={step.onClick} className={`${active ? primaryButton : ghostButton} w-full`}>{step.action}<ArrowRight className="h-4 w-4" /></button>}
          </li>
        );
      })}
    </ol>
  );
}

/** Início: o que fazer agora, a dúvida do link e os resultados (só depois do primeiro link). */
export function OverviewTab({ campaigns, go }: { campaigns: Campaign[] | null; go: GoToTab }) {
  const toast = useToast();
  const { can } = usePermissions();
  const [campaignId, setCampaignId] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);
  /** Totais sem filtro: o passo a passo não muda quando se filtra o resultado por campanha. */
  const [overall, setOverall] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    api<Summary>(`/api/indicacoes/summary${campaignId ? `?campaignId=${encodeURIComponent(campaignId)}` : ""}`)
      .then((data) => {
        if (!active) return;
        setSummary(data);
        if (!campaignId) setOverall(data);
      })
      .catch((error: Error) => {
        if (active) setFailed(true);
        toast.error("Indicações", error.message);
      });
    return () => { active = false; };
  }, [campaignId, toast]);

  if (!campaigns || (!overall && !failed)) return <div className="flex justify-center py-16"><LoadingSpinner label="Carregando..." size={28} /></div>;

  const live = campaigns.filter(isLiveNow);
  const canEdit = can("indicacoes.regras");
  const links = overall?.links ?? 0;
  const pending = overall?.pendingRewards ?? 0;
  const current = live.length === 0 ? 0 : pending > 0 ? 2 : 1;
  const steps: GuideStep[] = [
    {
      title: "Crie a campanha",
      text: "Escolha o que ganha quem indica e o que ganha o amigo que compra.",
      status: live.length > 0 ? `No ar: ${live.map((item) => item.name).join(", ")}` : campaigns.length > 0 ? "Nenhuma campanha no ar agora" : canEdit ? "Nenhuma campanha criada" : "Nenhuma campanha criada. Peça a um gestor para criar.",
      done: live.length > 0,
      action: campaigns.length > 0 ? "Ver campanhas" : canEdit ? "Criar campanha" : null,
      onClick: () => go("campanhas", campaigns.length === 0),
    },
    {
      title: "Envie o link ao cliente",
      text: "Busque o cliente e mande o link dele. Ele repassa para os amigos.",
      status: links > 0 ? `${n(links)} cliente(s) com link` : "Nenhum link enviado ainda",
      done: links > 0,
      action: live.length > 0 ? "Enviar link" : null,
      onClick: () => go("links"),
    },
    {
      title: "Entregue os prêmios",
      text: "O CRM encontra a compra do amigo no VMSet. Quando cada um retirar o prêmio, dê baixa.",
      status: pending > 0 ? `${n(pending)} prêmio(s) para entregar` : "Nenhum prêmio para entregar",
      done: false,
      action: links > 0 ? "Ver prêmios" : null,
      onClick: () => go("premios"),
    },
  ];

  // Funil acumulado: quem chegou em cada etapa (ou além dela).
  const reached = (step: number) => Object.entries(summary?.statusCounts ?? {}).filter(([status]) => stepIndex(status) >= step).reduce((sum, [, count]) => sum + count, 0);
  const funnel = summary ? [{ label: "Cliques no link", value: summary.clicks }, ...FUNNEL_STEPS.slice(1).map((status, index) => ({ label: STATUS_LABELS[status], value: reached(index + 1) }))] : [];
  const top = Math.max(1, ...funnel.map((row) => row.value));

  return (
    <div className="min-w-0 space-y-6">
      <section className="min-w-0 space-y-3">
        <h2 className="text-lg font-bold text-[#051647] dark:text-white">Como funciona</h2>
        <Guide steps={steps} current={current} />
        <div className="flex min-w-0 items-start gap-3 rounded-2xl bg-[#002187]/5 p-4 dark:bg-white/[0.05]">
          <Link2 className="mt-0.5 h-5 w-5 shrink-0 text-[#002187] dark:text-[#C4D600]" />
          <div className="min-w-0 text-sm text-slate-600 dark:text-slate-300">
            <p className="font-bold text-[#051647] dark:text-white">Cada cliente que indica tem o próprio link</p>
            <p className="mt-0.5">É pelo link que o CRM sabe quem ganha o prêmio. O cliente pode mandar o link dele para quantos amigos quiser. Não mande o mesmo link para vários clientes indicarem: todos os prêmios iriam para o dono dele.</p>
          </div>
        </div>
      </section>

      {links > 0 && (
        <section className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-[#051647] dark:text-white">Resultados</h2>
            {campaigns.length > 1 && <FilterSelect icon={Filter} label="Campanha" allLabel="Todas as campanhas" value={campaignId} onChange={setCampaignId} options={campaigns.map((item) => ({ value: item.id, label: item.name }))} />}
          </div>
          <div className="grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-4">
            {!summary ? Array.from({ length: 4 }, (_, index) => <KpiSkeleton key={index} />) : (
              <>
                <KpiCard icon={Link2} label="Clientes com link" value={n(summary.links)} hint="Clientes que já têm link de indicação" meta={`${n(summary.clicks)} clique(s) nos links`} tone="indigo" />
                <KpiCard icon={MessageSquare} label="Amigos no WhatsApp" value={n(summary.leads)} hint="Amigos que chamaram a loja pelo link" meta="Chamaram a loja pelo link" tone="violet" />
                <KpiCard icon={ShoppingBag} label="Amigos que compraram" value={n(summary.converted)} hint="Compras confirmadas no VMSet" meta={`${(summary.conversionRate * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% de quem chamou`} tone="emerald" />
                <KpiCard icon={Gift} label="Prêmios para entregar" value={n(summary.pendingRewards)} hint="Prêmios liberados que ainda não tiveram baixa" meta={`${n(summary.redeemedRewards)} já entregue(s)`} tone="amber" />
              </>
            )}
          </div>
          <div className={`${cardClass} min-w-0 p-4`}>
            <h3 className="text-sm font-bold text-[#051647] dark:text-white">Até onde as indicações chegaram</h3>
            <ul className="mt-4 space-y-2.5">
              {funnel.map((row) => (
                <li key={row.label} className="grid min-w-0 grid-cols-[minmax(0,8rem)_1fr_auto] items-center gap-3 text-xs sm:grid-cols-[12rem_1fr_auto]">
                  <span className="break-words font-medium text-slate-600 dark:text-slate-300">{row.label}</span>
                  <span className="h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10"><span className="block h-full rounded-full bg-[#002187] dark:bg-[#C4D600]" style={{ width: `${(row.value / top) * 100}%` }} /></span>
                  <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-100">{n(row.value)}</span>
                </li>
              ))}
            </ul>
            {summary && (
              <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">Passaram do prazo: <b>{n(summary.statusCounts.EXPIRADO ?? 0)}</b> · Canceladas (inclui quem tentou indicar a si mesmo): <b>{n(summary.statusCounts.CANCELADO ?? 0)}</b></p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
