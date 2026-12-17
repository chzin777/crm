"use client";

import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { SegmentedControl } from "@/components/dashboard/DashboardKit";
import { api } from "@/components/brasil-points/shared";
import { OverviewTab } from "@/components/referrals/OverviewTab";
import { ReferralsTab } from "@/components/referrals/ReferralsTab";
import { SiteReferralsTab } from "@/components/referrals/SiteReferralsTab";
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
    // Atalho do Painel ("Prêmios a entregar"): já abre na aba certa.
    if (new URLSearchParams(window.location.search).get("aba") === "premios") setTab("premios"); // eslint-disable-line react-hooks/set-state-in-effect -- leitura única do endereço
  }, [loadCampaigns]);

  const go = useCallback((next: ReferralTab, newCampaign = false) => {
    setStartNew(newCampaign);
    setTab(next);
  }, []);

  return (
    <main className="w-full min-w-0 space-y-4 pb-24">
      <PageHeader title="Indicação Premiada" description="Seu cliente indica um amigo. O amigo compra. Os dois ganham prêmio.">
        <div className="max-w-full shrink-0 overflow-x-auto">
          <SegmentedControl<ReferralTab> label="Seção" value={tab} onChange={(next) => go(next)} options={[{ value: "inicio", label: "Início" }, { value: "campanhas", label: "1. Campanhas" }, { value: "links", label: "2. Enviar links" }, { value: "premios", label: "3. Entregar prêmios" }, { value: "site", label: "Compras do site" }]} />
        </div>
      </PageHeader>
      {tab === "inicio" ? <OverviewTab campaigns={campaigns} go={go} />
        : tab === "campanhas" ? <CampaignsTab campaigns={campaigns} reload={loadCampaigns} startNew={startNew} onCreated={() => go("links")} />
        : tab === "links" ? <LinkGeneratorTab campaigns={campaigns} go={go} />
        : tab === "site" ? <SiteReferralsTab />
        : <ReferralsTab campaigns={campaigns ?? []} />}
    </main>
  );
}
