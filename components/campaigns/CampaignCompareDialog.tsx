"use client";

import { useState } from "react";
import { Check, Search, Trophy, X } from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import type { CampaignResult } from "@/lib/campaign-overview";

const MAX = 3;
const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const int = (value: number) => value.toLocaleString("pt-BR");
const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : null);
const pctLabel = (value: number | null) => (value === null ? "—" : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);

type Row = { label: string; value: (row: CampaignResult) => number | null; format: (value: number | null) => string; better: "high" | "low" };

const ROWS: Row[] = [
  { label: "Enviados", value: (row) => row.dispatched, format: (value) => (value === null ? "—" : int(value)), better: "high" },
  { label: "Entrega", value: (row) => pct(row.delivered, row.dispatched), format: pctLabel, better: "high" },
  { label: "Leitura", value: (row) => pct(row.read, row.delivered), format: pctLabel, better: "high" },
  { label: "Resposta", value: (row) => pct(row.replied, row.delivered), format: pctLabel, better: "high" },
  { label: "Pedidos no ERP", value: (row) => row.orders, format: (value) => (value === null ? "—" : int(value)), better: "high" },
  { label: "Faturamento", value: (row) => row.revenue, format: (value) => (value === null ? "—" : brl(value)), better: "high" },
  { label: "Custo Meta", value: (row) => row.cost, format: (value) => (value === null ? "—" : brl(value)), better: "low" },
  { label: "Custo por pedido", value: (row) => (row.orders > 0 && row.cost > 0 ? row.cost / row.orders : null), format: (value) => (value === null ? "—" : brl(value)), better: "low" },
  { label: "ROI", value: (row) => (row.roi === null ? null : row.roi * 100), format: (value) => (value === null ? "—" : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%`), better: "high" },
];

/** Escolha de 2 ou 3 disparos e as mesmas métricas lado a lado, com a melhor de cada linha destacada. */
export function CampaignCompareDialog({ results, onClose }: { results: CampaignResult[]; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string[]>(() => [...results].sort((a, b) => b.revenue - a.revenue || b.replied - a.replied).slice(0, 2).map((row) => row.id));
  const chosen = picked.map((id) => results.find((row) => row.id === id)).filter((row): row is CampaignResult => Boolean(row));
  const term = query.trim().toLocaleLowerCase("pt-BR");
  const options = results.filter((row) => !term || row.name.toLocaleLowerCase("pt-BR").includes(term)).slice(0, 60);
  const toggle = (id: string) => setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : current.length >= MAX ? current : [...current, id]));

  return (
    <EntityDialog titleId="campaign-compare-title" title="Comparar campanhas" description={`Escolha até ${MAX} disparos para ver as métricas lado a lado.`} size="xl" onClose={onClose}>
      <div className="grid min-h-0 gap-4 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-2">
          <label className="relative block">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Buscar disparo" placeholder="Buscar disparo" className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]" />
          </label>
          <ul className="max-h-[min(22rem,40dvh)] space-y-1 overflow-y-auto pr-1 lg:max-h-[60dvh]">
            {options.map((row) => {
              const active = picked.includes(row.id);
              const disabled = !active && picked.length >= MAX;
              return (
                <li key={row.id}>
                  <button type="button" disabled={disabled} onClick={() => toggle(row.id)} aria-pressed={active} className={`flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${active ? "border-[#002187] bg-[#002187]/5 dark:border-[#C4D600] dark:bg-[#C4D600]/10" : "border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"}`}>
                    <span className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${active ? "border-[#002187] bg-[#002187] text-white dark:border-[#C4D600] dark:bg-[#C4D600] dark:text-[#051647]" : "border-slate-300 dark:border-slate-600"}`}>{active && <Check className="h-3 w-3" />}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-semibold text-slate-800 dark:text-slate-100">{row.name}</span>
                      <span className="block text-[10px] text-slate-400">{row.origin} · {int(row.dispatched)} enviados · {brl(row.revenue)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
            {options.length === 0 && <li className="px-2 py-6 text-center text-xs text-slate-400">Nenhum disparo encontrado.</li>}
          </ul>
        </div>

        <div className="min-w-0">
          {chosen.length < 2 ? (
            <p className="rounded-xl bg-slate-50 px-4 py-10 text-center text-xs text-slate-500 dark:bg-slate-800/40 dark:text-slate-400">Escolha pelo menos 2 disparos na lista para comparar.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
              <table className="w-full min-w-[420px] border-collapse text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/40">
                  <tr>
                    <th className="w-32 px-3 py-2.5 text-[10px] font-bold uppercase text-slate-400">Métrica</th>
                    {chosen.map((row) => (
                      <th key={row.id} className="px-3 py-2.5 align-top">
                        <div className="flex min-w-0 items-start justify-between gap-1">
                          <span className="min-w-0 break-words text-xs font-bold text-slate-900 dark:text-white">{row.name}</span>
                          <button type="button" onClick={() => toggle(row.id)} aria-label={`Tirar ${row.name} da comparação`} className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-md text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-white"><X className="h-3.5 w-3.5" /></button>
                        </div>
                        <span className="text-[10px] font-normal text-slate-400">{row.origin}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {ROWS.map((metric) => {
                    const values = chosen.map((row) => metric.value(row));
                    const valid = values.filter((value): value is number => value !== null);
                    const best = valid.length > 1 ? (metric.better === "high" ? Math.max(...valid) : Math.min(...valid)) : null;
                    const tie = best !== null && valid.filter((value) => value === best).length === valid.length;
                    return (
                      <tr key={metric.label}>
                        <th scope="row" className="px-3 py-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">{metric.label}</th>
                        {values.map((value, index) => {
                          const winner = best !== null && !tie && value === best;
                          return (
                            <td key={chosen[index].id} className={`whitespace-nowrap px-3 py-2 tabular-nums ${winner ? "font-bold text-[#051647] dark:text-[#C4D600]" : "text-slate-700 dark:text-slate-200"}`}>
                              <span className="inline-flex items-center gap-1">{metric.format(value)}{winner && <Trophy className="h-3 w-3 text-[#C4D600]" aria-label="melhor" />}</span>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-2 text-[10px] text-slate-400">Entrega sobre os enviados; leitura e resposta sobre os entregues. Vendas do ERP pela janela de conversão de cada campanha.</p>
        </div>
      </div>
    </EntityDialog>
  );
}
