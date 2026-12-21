"use client";

import Link from "next/link";
import { BarChart3, Settings } from "lucide-react";
import { compact } from "@/components/instagram/types";

/** Nome em português de cada número da Meta, na ordem em que aparecem. */
const METRICS: [string, string][] = [
  ["views", "Visualizações"], ["reach", "Alcance"], ["total_interactions", "Interações"], ["accounts_engaged", "Contas que interagiram"], ["replies", "Respostas"], ["shares", "Compartilhamentos"],
  ["saved", "Salvos"], ["profile_visits", "Visitas ao perfil"], ["follows", "Novos seguidores"], ["navigation", "Toques de navegação"],
];

export const metricRows = (values: Record<string, number> | null) => METRICS.flatMap(([key, label]) => (values?.[key] === undefined ? [] : [{ key, label, value: values[key] }]));

export function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-200/80 bg-white px-3 py-2 dark:border-slate-800 dark:bg-[#07194f]">
      <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400" title={label}>{label}</p>
      <p className="text-lg font-bold tabular-nums text-slate-900 dark:text-white" title={value.toLocaleString("pt-BR")}>{compact(value)}</p>
    </div>
  );
}

/** Aviso único de quando o token ainda não tem a permissão de métricas. */
export function InsightsNotice() {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-[#F7915E]/50 bg-[#F7915E]/10 px-3 py-2 text-xs text-slate-700 dark:text-slate-200">
      <BarChart3 className="h-4 w-4 shrink-0 text-[#F7915E]" />
      <span className="min-w-0 flex-1">Visualizações, alcance e região aparecem quando o token tiver a permissão <strong>instagram_manage_insights</strong>.</span>
      <Link href="/configuracoes#instagram" className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#002187] hover:underline dark:text-[#C4D600]"><Settings className="h-3.5 w-3.5" />Configurações</Link>
    </div>
  );
}
