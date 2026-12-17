"use client";

import { useState } from "react";
import Image from "next/image";
import { PageHeader } from "@/components/PageHeader";
import { SegmentedControl } from "@/components/dashboard/DashboardKit";
import { RulesTab } from "@/components/brasil-points/RulesTab";
import { RankingTab } from "@/components/brasil-points/RankingTab";
import { RewardsTab } from "@/components/brasil-points/RewardsTab";

type Tab = "ranking" | "regras" | "premios";

/** Brasil Points: gamificação comercial dos vendedores (regras, ranking/extrato e prêmios/resgates). */
export default function BrasilPointsPage() {
  const [tab, setTab] = useState<Tab>("ranking");
  return (
    <main className="w-full min-w-0 space-y-4 pb-24">
      <PageHeader
        title="Brasil Points"
        description="Pontos por vendas faturadas no VMSet, WhatsApp e NPS; estorno automático em devolução ou cancelamento; prêmios resgatados pelo app."
        media={<Image src="/images/brasil-point-transparent.png" alt="" width={768} height={768} className="h-14 w-14 shrink-0 object-contain" />}
      >
        <div className="max-w-full shrink-0 overflow-x-auto">
          <SegmentedControl<Tab> label="Seção" value={tab} onChange={setTab} options={[{ value: "ranking", label: "Ranking & Extrato" }, { value: "regras", label: "Critérios & Regras" }, { value: "premios", label: "Premiações & Resgates" }]} />
        </div>
      </PageHeader>
      {tab === "ranking" ? <RankingTab /> : tab === "regras" ? <RulesTab /> : <RewardsTab />}
    </main>
  );
}
