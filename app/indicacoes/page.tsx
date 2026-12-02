"use client";

import { useCallback, useEffect, useState } from "react";
import { Gift } from "lucide-react";
import { SegmentedControl } from "@/components/dashboard/DashboardKit";
import { api } from "@/components/brasil-points/shared";
import { OverviewTab } from "@/components/referrals/OverviewTab";
import { ReferralsTab } from "@/components/referrals/ReferralsTab";
import { LinkGeneratorTab } from "@/components/referrals/LinkGeneratorTab";
import { CampaignsTab } from "@/components/referrals/CampaignsTab";
import type { Campaign } from "@/components/referrals/types";

type Tab = "visao" | "indicacoes" | "links" | "regras";

/** Indicação Premiada: KPIs, indicações com baixa de prêmio, gerador de link por cliente e regras/campanhas. */
export default function IndicacoesPage() {
  const [tab, setTab] = useState<Tab>("visao");
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const loadCampaigns = useCallback(() => api<Campaign[]>("/api/indicacoes/campaigns").then(setCampaigns).catch(() => setCampaigns([])), []);
  useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  return (
    <main className="w-full min-w-0 space-y-4 px-3 pb-24 pt-4 md:px-6 md:pt-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#C4D600] text-[#051647]"><Gift className="h-6 w-6" /></span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F7915E]">Relacionamento</p>
            <h1 className="text-2xl font-bold tracking-tight text-[#051647] dark:text-white">Indicação Premiada</h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Cliente indica pelo link, o amigo chega no WhatsApp, a compra é validada no VMSet e os dois ganham.</p>
          </div>
        </div>
        <div className="max-w-full shrink-0 overflow-x-auto">
          <SegmentedControl<Tab> label="Seção" value={tab} onChange={setTab} options={[{ value: "visao", label: "Visão geral" }, { value: "indicacoes", label: "Indicações & Prêmios" }, { value: "links", label: "Gerar link" }, { value: "regras", label: "Regras & Campanhas" }]} />
        </div>
      </header>
      {tab === "visao" ? <OverviewTab campaigns={campaigns ?? []} /> : tab === "indicacoes" ? <ReferralsTab campaigns={campaigns ?? []} /> : tab === "links" ? <LinkGeneratorTab campaigns={campaigns ?? []} /> : <CampaignsTab campaigns={campaigns} reload={loadCampaigns} />}
    </main>
  );
}
