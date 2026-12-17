"use client";

import { useCallback, useEffect, useState } from "react";
import { Gift } from "lucide-react";
import { SegmentedControl } from "@/components/dashboard/DashboardKit";
import { api } from "@/components/brasil-points/shared";
import { OverviewTab } from "@/components/referrals/OverviewTab";
import { ReferralsTab } from "@/components/referrals/ReferralsTab";
import { LinkGeneratorTab } from "@/components/referrals/LinkGeneratorTab";
import { CampaignsTab } from "@/components/referrals/CampaignsTab";
import type { Campaign, ReferralTab } from "@/components/referrals/types";

/** Indicação Premiada: passo a passo com resultados, campanhas, envio do link por cliente e entrega dos prêmios. */
export default function IndicacoesPage() {
  const [tab, setTab] = useState<ReferralTab>("inicio");
  /** Abre a aba Campanhas já com o assistente de nova campanha. */
  const [startNew, setStartNew] = useState(false);
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const loadCampaigns = useCallback(() => api<Campaign[]>("/api/indicacoes/campaigns").then(setCampaigns).catch(() => setCampaigns([])), []);
  useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  const go = useCallback((next: ReferralTab, newCampaign = false) => {
    setStartNew(newCampaign);
    setTab(next);
  }, []);

  return (
    <main className="w-full min-w-0 space-y-4 px-3 pb-24 pt-4 md:px-6 md:pt-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#C4D600] text-[#051647]"><Gift className="h-6 w-6" /></span>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-[#051647] dark:text-white">Indicação Premiada</h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Seu cliente indica um amigo. O amigo compra. Os dois ganham prêmio.</p>
          </div>
        </div>
        <div className="max-w-full shrink-0 overflow-x-auto">
          <SegmentedControl<ReferralTab> label="Seção" value={tab} onChange={(next) => go(next)} options={[{ value: "inicio", label: "Início" }, { value: "campanhas", label: "1. Campanhas" }, { value: "links", label: "2. Enviar links" }, { value: "premios", label: "3. Entregar prêmios" }]} />
        </div>
      </header>
      {tab === "inicio" ? <OverviewTab campaigns={campaigns} go={go} />
        : tab === "campanhas" ? <CampaignsTab campaigns={campaigns} reload={loadCampaigns} startNew={startNew} onCreated={() => go("links")} />
        : tab === "links" ? <LinkGeneratorTab campaigns={campaigns} go={go} />
        : <ReferralsTab campaigns={campaigns ?? []} />}
    </main>
  );
}
