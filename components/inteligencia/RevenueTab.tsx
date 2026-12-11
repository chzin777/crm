"use client";

import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { ArrowDownRight, ArrowUpRight, BadgeDollarSign, CalendarClock, ChartNoAxesCombined, ChevronRight, Store } from "lucide-react";
import type { RevenueReport } from "@/lib/inteligencia/types";
import type { Filters } from "@/components/inteligencia/IntelligenceDashboard";
import { change, dateBR, Delta, Diverging, downloadCsv, EASE, Empty, ErrorBox, GhostButton, Kpi, Loading, money, moneyFull, Notice, Panel, pct, round2, Seg, StoreTag, th, useJson } from "@/components/inteligencia/kit";

type View = "queda" | "crescimento" | "todas";

/** Pergunta 1: quais lojas tiveram queda (e crescimento) de faturamento, com a participação de cada uma. */
export function RevenueTab({ filters, onOpenStore }: { filters: Filters; onOpenStore: (store: number) => void }) {
  const { data, error, loading } = useJson<RevenueReport>(`/api/inteligencia/faturamento?${filters.query}`);
  const [view, setView] = useState<View>("queda");

  const stores = useMemo(() => (data?.stores ?? []).filter((s) => filters.region === "Todas" || s.region === filters.region), [data, filters.region]);
  // Participações recalculadas na região escolhida: soma 100% dentro do que está na tela.
  const totals = useMemo(() => {
    const drop = stores.filter((s) => s.diff < 0).reduce((sum, s) => sum + s.diff, 0);
    const growth = stores.filter((s) => s.diff > 0).reduce((sum, s) => sum + s.diff, 0);
    return {
      revenue: stores.reduce((s, r) => s + r.revenue, 0),
      revenueCmp: stores.reduce((s, r) => s + r.revenueCmp, 0),
      drop,
      growth,
      dropCount: stores.filter((s) => s.diff < 0).length,
      growthCount: stores.filter((s) => s.diff > 0).length,
    };
  }, [stores]);
  const rows = useMemo(() => {
    const list = stores.map((s) => ({ ...s, dropShare: s.diff < 0 && totals.drop ? s.diff / totals.drop : null, growthShare: s.diff > 0 && totals.growth ? s.diff / totals.growth : null }));
    if (view === "queda") return list.filter((s) => s.diff < 0).sort((a, b) => a.diff - b.diff);
    if (view === "crescimento") return list.filter((s) => s.diff > 0).sort((a, b) => b.diff - a.diff);
    return list.sort((a, b) => a.diff - b.diff);
  }, [stores, totals, view]);
  const maxAbs = Math.max(1, ...rows.map((r) => Math.abs(r.diff)));

  if (error) return <ErrorBox message={error} />;
  if (!data) return <Loading text="Calculando o faturamento das lojas…" />;

  const exportRows = () =>
    downloadCsv(
      `faturamento-${data.from}-a-${data.to}.csv`,
      ["Loja", "Região", "Faturamento", "Comparação", "Variação R$", "Variação %", "Participação na queda", "Participação no crescimento"],
      rows.map((r) => [r.label + (r.sub ? ` ${r.sub}` : ""), r.region, round2(r.revenue), round2(r.revenueCmp), round2(r.diff), r.pct === null ? "" : round2(r.pct * 100), r.dropShare === null ? "" : round2(r.dropShare * 100), r.growthShare === null ? "" : round2(r.growthShare * 100)]),
    );

  return (
    <div className={`space-y-5 transition-opacity duration-300 ${loading ? "opacity-60" : ""}`}>
      {!data.data.complete && (
        <Notice tone="warn">
          Faltam {data.data.missing + data.data.missingCmp} dia(s) de vendas sincronizados nesses períodos{data.data.firstDay && ` (histórico desde ${dateBR(data.data.firstDay)})`}. Os valores podem estar incompletos.
        </Notice>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={BadgeDollarSign} label="Faturamento no período" value={totals.revenue} previous={totals.revenueCmp} format={money} sub={<span>{dateBR(data.from)} a {dateBR(data.to)}</span>} />
        <Kpi icon={CalendarClock} tone="slate" label="Período de comparação" value={totals.revenueCmp} format={money} sub={<span>{dateBR(data.cmpFrom)} a {dateBR(data.cmpTo)}</span>} delay={0.05} />
        <Kpi icon={ArrowDownRight} tone="orange" label="Lojas em queda" value={totals.dropCount} format={(n) => `${Math.round(n)} de ${stores.length}`} sub={<span>perderam {money(-totals.drop)}</span>} delay={0.1} />
        <Kpi icon={ArrowUpRight} tone="lime" label="Lojas em crescimento" value={totals.growthCount} format={(n) => `${Math.round(n)} de ${stores.length}`} sub={<span>ganharam {money(totals.growth)}</span>} delay={0.15} />
      </div>

      <Panel
        icon={ChartNoAxesCombined}
        title="Quais lojas tiveram queda de faturamento?"
        subtitle={
          <>
            <strong className="font-semibold text-slate-700">Participação na queda</strong> = valor perdido pela loja ÷ soma do que perderam as lojas que caíram ({moneyFull(-totals.drop)}). Lojas que cresceram não entram nessa conta. Faturamento líquido de devoluções,
            ordenado pelo valor perdido. Toque numa loja para ver os possíveis motivos.
          </>
        }
        actions={
          <>
            <Seg
              size="sm"
              value={view}
              onChange={setView}
              options={[
                { value: "queda", label: `Quedas (${totals.dropCount})` },
                { value: "crescimento", label: `Crescimentos (${totals.growthCount})` },
                { value: "todas", label: "Todas" },
              ]}
            />
            <GhostButton onClick={exportRows}>CSV</GhostButton>
          </>
        }
        delay={0.1}
      >
        {rows.length === 0 ? (
          <Empty icon={Store} title={view === "queda" ? "Nenhuma loja teve queda nesse período" : "Nenhuma loja nessa situação"} />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-y border-slate-100 bg-slate-50/60 text-left">
                    <th className={`${th} pl-6`}>Loja</th>
                    <th className={`${th} text-right`}>Faturamento</th>
                    <th className={`${th} text-right`}>Comparação</th>
                    <th className={`${th} w-[30%] text-center`}>Variação</th>
                    <th className={`${th} text-right`}>R$</th>
                    <th className={`${th} text-right`}>%</th>
                    <th className={`${th} pr-6 text-right`}>{view === "crescimento" ? "Part. no crescimento" : "Part. na queda"}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <motion.tr
                      key={r.code}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.35, delay: Math.min(i * 0.025, 0.5), ease: EASE }}
                      onClick={() => onOpenStore(r.code)}
                      className="group cursor-pointer border-b border-slate-100 transition-colors last:border-0 hover:bg-[#002187]/[0.03]"
                    >
                      <td className="py-3 pl-6 pr-3">
                        <StoreTag label={r.label} sub={r.sub} region={r.region} />
                      </td>
                      <td className="px-3 py-3 text-right font-semibold tabular-nums text-slate-900">{money(r.revenue)}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-500">{money(r.revenueCmp)}</td>
                      <td className="px-3 py-3">
                        <Diverging value={r.diff} max={maxAbs} />
                      </td>
                      <td className="px-3 py-3 text-right">
                        <Delta value={r.diff} money className="text-xs" />
                      </td>
                      <td className="px-3 py-3 text-right text-xs tabular-nums text-slate-600">{pct(r.pct, true)}</td>
                      <td className="py-3 pl-3 pr-6 text-right">
                        <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-slate-900">
                          {pct(view === "crescimento" ? r.growthShare : r.dropShare)}
                          <ChevronRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#002187]" />
                        </span>
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-slate-100 md:hidden">
              {rows.map((r) => (
                <li key={r.code}>
                  <button type="button" onClick={() => onOpenStore(r.code)} className="w-full cursor-pointer px-4 py-3.5 text-left active:bg-slate-50">
                    <div className="flex items-start justify-between gap-3">
                      <StoreTag label={r.label} sub={r.sub} region={r.region} />
                      <Delta value={r.diff} money className="text-sm" />
                    </div>
                    <div className="mt-2.5">
                      <Diverging value={r.diff} max={maxAbs} className="h-2" />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-slate-500">
                      <span>
                        {money(r.revenue)} vs {money(r.revenueCmp)}
                      </span>
                      <span>{pct(r.pct, true)}</span>
                      {r.dropShare !== null && <span className="font-semibold text-slate-700">{pct(r.dropShare)} da queda</span>}
                      {r.growthShare !== null && <span className="font-semibold text-slate-700">{pct(r.growthShare)} do crescimento</span>}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
      <p className="px-1 text-[11px] text-slate-400">Variação da rede: {money(totals.revenue - totals.revenueCmp)} ({pct(change(totals.revenue, totals.revenueCmp), true)}).</p>
    </div>
  );
}
