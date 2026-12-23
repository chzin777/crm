"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Headset, Pencil, Plus, Target } from "lucide-react";
import { EmptyState, Pagination, cardClass } from "@/components/dashboard/DashboardKit";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { GoalDialog, ruleLabel } from "@/components/attendants/AttendantDashboard";
import type { RewardRule } from "@/lib/attendants/reward";
import { formatGoal, monthLabel } from "@/lib/seller-goals-shared";

type Row = {
  id: string;
  name: string;
  salesTarget: number | null;
  revenueTarget: number | null;
  rewardMode: RewardRule["mode"] | null;
  rewardValue: number | null;
  rewardStep: number | null;
  /** Premiação estimada do mês pela regra que vale para o atendente. */
  reward: number;
  validSales: number;
  revenue: number;
  percent: number | null;
  status: "no_goal" | "achieved" | "on_track" | "behind";
};
type Data = { month: string; attendants: Row[]; fallback: RewardRule; canConfigure: boolean };

const money = (value: number) => formatGoal("VALOR", value);
const STATUS: Record<Row["status"], { label: string; className: string; bar: string }> = {
  achieved: { label: "Meta batida", className: "bg-[#C4D600] text-[#051647]", bar: "bg-[#C4D600]" },
  on_track: { label: "No ritmo", className: "bg-emerald-500/10 text-emerald-700 ring-1 ring-emerald-500/20 dark:text-emerald-300", bar: "bg-emerald-500" },
  behind: { label: "Abaixo do ritmo", className: "bg-[#F7915E]/15 text-[#9a3d12] ring-1 ring-[#F7915E]/30 dark:text-[#F7915E]", bar: "bg-[#F7915E]" },
  no_goal: { label: "Sem meta", className: "bg-slate-500/10 text-slate-600 ring-1 ring-slate-500/20 dark:text-slate-300", bar: "bg-slate-300 dark:bg-slate-600" },
};
const PAGE_SIZES = [10, 15, 25, 50];

/** /vendas/metas › Atendentes: meta mensal de cada atendente (vendas e/ou faturamento + premiação) e o realizado do mês. */
export function AttendantGoalsPanel({ month, query }: { month: string; query: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [page, setPage] = useState(0);
  const [perPage, setPerPage] = useState(15);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/atendentes/goals?month=${month}`, { cache: "no-store" });
      const body = (await response.json().catch(() => ({}))) as { data?: Data; error?: string };
      if (!response.ok || !body.data) throw new Error(body.error ?? "Não foi possível carregar as metas dos atendentes.");
      setData(body.data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar as metas dos atendentes.");
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const term = query.trim().toLocaleLowerCase("pt-BR");
  const rows = useMemo(() => (data?.attendants ?? []).filter((row) => !term || row.name.toLocaleLowerCase("pt-BR").includes(term)), [data, term]);
  const safePage = Math.min(page, Math.max(0, Math.ceil(rows.length / perPage) - 1));
  const visible = rows.slice(safePage * perPage, (safePage + 1) * perPage);
  const withGoal = (data?.attendants ?? []).filter((row) => row.status !== "no_goal").length;
  const ownRule = (row: Row): RewardRule | null => (row.rewardMode === null || row.rewardValue === null ? null : { mode: row.rewardMode, value: row.rewardValue, step: row.rewardStep });
  const ruleText = (row: Row) => {
    const own = ownRule(row);
    return own ? ruleLabel(own) : `${ruleLabel(data?.fallback ?? null)} (regra geral)`;
  };

  if (loading && !data) return <div className="flex justify-center py-16"><LoadingSpinner label="Carregando metas dos atendentes..." size={32} /></div>;
  if (error && !data) return <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">{error}</p>;
  if (!data) return null;

  return (
    <section className={`${cardClass} min-w-0 overflow-hidden`}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-white/5">
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 text-sm font-bold text-[#051647] dark:text-white"><Headset className="h-4 w-4 text-[#002187]" />Metas dos atendentes · {monthLabel(data.month)}</span>
          <span className="block text-[11px] text-slate-500 dark:text-slate-400">{withGoal} de {data.attendants.length} com meta · vendas validadas e faturamento atribuídos ao atendimento do WhatsApp</span>
        </span>
        {data.canConfigure && (
          <button type="button" onClick={() => setEditing("new")} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#051647] px-3 text-xs font-semibold text-white hover:bg-[#002187] dark:bg-[#C4D600] dark:text-[#051647]">
            <Plus className="h-3.5 w-3.5" />Definir meta
          </button>
        )}
      </header>

      {rows.length === 0 ? (
        <div className="p-4"><EmptyState icon={Target} title={data.attendants.length ? "Nenhum atendente encontrado" : "Nenhum atendente no atendimento"} text={data.attendants.length ? "Mude a busca." : "Atendentes aparecem aqui quando têm acesso ao /chat."} /></div>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-white/5">
          {visible.map((row) => {
            const status = STATUS[row.status];
            const percent = Math.min(100, row.percent ?? 0);
            return (
              <li key={row.id} className="grid min-w-0 gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto] sm:items-center sm:gap-4">
                <div className="min-w-0">
                  <p className="flex min-w-0 items-center gap-2"><span className="truncate text-sm font-semibold text-slate-900 dark:text-white">{row.name}</span><span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${status.className}`}>{status.label}</span></p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Premiação: <strong className="tabular-nums text-[#5f6b00] dark:text-[#C4D600]">{money(row.reward)}</strong> · {ruleText(row)}</p>
                </div>
                <div className="min-w-0 text-xs tabular-nums text-slate-600 dark:text-slate-300">
                  <p>Meta: {row.salesTarget !== null ? `${row.salesTarget} vendas` : "—"}{row.revenueTarget !== null ? ` · ${money(row.revenueTarget)}` : ""}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Realizado: {row.validSales} venda{row.validSales === 1 ? "" : "s"} · {money(row.revenue)}</p>
                </div>
                <div className="flex min-w-0 items-center gap-2">
                  <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-white/5" role="progressbar" aria-label={`Meta de ${row.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}><div className={`h-full rounded-full ${status.bar}`} style={{ width: `${percent}%` }} /></div>
                  <span className="w-12 shrink-0 text-right text-[11px] tabular-nums text-slate-500 dark:text-slate-400">{row.percent === null ? "—" : `${Math.round(row.percent)}%`}</span>
                </div>
                {data.canConfigure ? (
                  <button type="button" onClick={() => setEditing(row)} aria-label={`Editar meta de ${row.name}`} className="inline-flex h-8 cursor-pointer items-center justify-center gap-1 justify-self-start rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-[#051647] hover:bg-slate-50 sm:justify-self-end dark:border-white/10 dark:text-white dark:hover:bg-white/5">
                    <Pencil className="h-3.5 w-3.5" />{row.status === "no_goal" ? "Definir" : "Editar"}
                  </button>
                ) : <span />}
              </li>
            );
          })}
        </ul>
      )}

      {rows.length > 0 && (
        <Pagination className="border-t border-slate-100 px-4 py-3 dark:border-white/5" page={safePage} pageSize={perPage} total={rows.length} noun="atendentes" onChange={setPage} pageSizes={PAGE_SIZES} onPageSizeChange={(size) => { setPerPage(size); setPage(0); }} />
      )}

      {editing && (
        <GoalDialog
          attendants={data.attendants.map(({ id, name }) => ({ id, name }))}
          month={data.month}
          initialAttendant={editing === "new" ? "" : editing.id}
          initial={editing === "new" || editing.status === "no_goal" && editing.salesTarget === null && editing.revenueTarget === null ? null : {
            salesTarget: editing.salesTarget,
            revenueTarget: editing.revenueTarget,
            reward: ownRule(editing),
          }}
          fallback={data.fallback}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); void load(); }}
        />
      )}
    </section>
  );
}
