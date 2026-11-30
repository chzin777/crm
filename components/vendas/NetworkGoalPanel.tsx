"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarDays, Info, Loader2, Network, Pencil, Plus, Receipt, ShoppingBag, Trash2 } from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import { MoneyInput, QuantityInput } from "@/components/NumericInputs";
import { useToast } from "@/components/ToastProvider";
import { cardClass } from "@/components/dashboard/DashboardKit";
import { formatGoal } from "@/lib/seller-goals-shared";
import type { NetworkPeriodType } from "@/lib/sales-goals/network";

type GoalRow = {
  id: string; periodType: NetworkPeriodType; startDate: string; endDate: string; amount: number; ordersTarget: number | null; ticketTarget: number | null;
  updatedBy: string | null; updatedAt: string; label: string; realized: number; orders: number; ticket: number; percent: number; current: boolean;
};
type View = { month: string; goals: GoalRow[]; storesSum: number; canEdit: boolean };
type Draft = { id: string | null; periodType: NetworkPeriodType; month: string; date: string; startDate: string; endDate: string; amount: number; ordersTarget: number; ticketTarget: number };

const money = (value: number) => formatGoal("VALOR", value);
const TYPE_LABEL: Record<NetworkPeriodType, string> = { month: "Mês", day: "Dia", range: "Período", daily_default: "Diária padrão" };
const todayBr = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const inputClass = "h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[#002187] dark:border-white/10 dark:bg-white/[0.04] dark:text-white";
const labelClass = "block min-w-0 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400";
const button = "inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl px-3.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50";

/** Meta principal do mês no card: a do mês; senão a que vale hoje; senão a primeira. */
const mainGoal = (goals: GoalRow[]) => goals.find((goal) => goal.periodType === "month") ?? goals.find((goal) => goal.current && goal.periodType !== "daily_default") ?? goals[0] ?? null;

/**
 * Meta Geral (Rede) em /vendas/metas: meta consolidada da empresa, independente das metas de lojas e vendedores.
 * `full` = lista todas as Metas Gerais do mês (aba "Meta Geral (Rede)"); senão só o card de resumo.
 */
export function NetworkGoalPanel({ month, full }: { month: string; full: boolean }) {
  const toast = useToast();
  const [data, setData] = useState<View | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch(`/api/vendas/metas/geral?month=${month}`, { cache: "no-store" }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as { data?: View; error?: string } | null;
    if (!response?.ok || !body?.data) return toast.error("Meta Geral", body?.error ?? "Não foi possível carregar.");
    setData(body.data);
  }, [month, toast]);

  useEffect(() => { void load(); }, [load]);

  const openNew = () => setDraft({ id: null, periodType: "month", month, date: todayBr(), startDate: `${month}-01`, endDate: todayBr(), amount: 0, ordersTarget: 0, ticketTarget: 0 });
  const openEdit = (goal: GoalRow) => setDraft({
    id: goal.id, periodType: goal.periodType, month: goal.startDate.slice(0, 7), date: goal.startDate, startDate: goal.startDate, endDate: goal.endDate,
    amount: goal.amount, ordersTarget: goal.ordersTarget ?? 0, ticketTarget: goal.ticketTarget ?? 0,
  });

  async function remove(goal: GoalRow) {
    if (!window.confirm(`Excluir a Meta Geral de ${goal.label}?`)) return;
    setBusy(goal.id);
    const response = await fetch(`/api/vendas/metas/geral/${goal.id}`, { method: "DELETE" }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as { error?: string } | null;
    setBusy(null);
    if (!response?.ok) return toast.error("Meta não excluída", body?.error ?? "Tente de novo.");
    toast.success("Meta Geral excluída", "O /vendas/ao-vivo volta a usar a soma das lojas.");
    void load();
  }

  const main = data ? mainGoal(data.goals) : null;
  const others = data ? data.goals.filter((goal) => goal.id !== main?.id) : [];

  return (
    <section className="min-w-0 space-y-3" aria-label="Meta Geral (Rede)">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-2 text-base font-bold text-[#051647] dark:text-white"><Network className="h-5 w-5 shrink-0 text-[#F7915E]" /><span className="truncate">Meta Geral (Rede)</span></h2>
        {data?.canEdit && (
          <button type="button" onClick={openNew} className={`${button} bg-[#C4D600] text-[#051647] hover:bg-[#b3c400]`}><Plus className="h-4 w-4" />Definir Meta Geral</button>
        )}
      </div>

      {!data ? (
        <div className={`${cardClass} flex h-28 items-center justify-center`}><Loader2 className="h-5 w-5 animate-spin text-slate-400" aria-label="Carregando Meta Geral" /></div>
      ) : !main ? (
        <div className={`${cardClass} flex min-w-0 items-start gap-3 p-4 text-sm text-slate-600 dark:text-slate-300`}>
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#002187] dark:text-[#C4D600]" />
          <p className="min-w-0 break-words">
            Nenhuma Meta Geral neste mês. Defina uma meta única para a rede (dia, mês ou período), sem cadastrar loja por loja.
            {data.storesSum > 0 ? ` Hoje o painel usa a soma das metas das lojas: ${money(data.storesSum)}.` : ""}
          </p>
        </div>
      ) : (
        <GoalCard goal={main} storesSum={data.storesSum} canEdit={data.canEdit} busy={busy === main.id} onEdit={() => openEdit(main)} onDelete={() => void remove(main)} />
      )}

      {full && data && others.length > 0 && (
        <ul className="grid min-w-0 grid-cols-1 items-stretch gap-2 md:grid-cols-2 xl:grid-cols-3">
          {others.map((goal) => (
            <li key={goal.id} className={`${cardClass} flex h-full min-w-0 flex-col gap-2 p-3`}>
              <div className="flex min-w-0 items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{TYPE_LABEL[goal.periodType]}</p>
                  <p className="truncate text-sm font-bold text-[#051647] dark:text-white">{goal.label}</p>
                </div>
                <p className="shrink-0 text-sm font-extrabold tabular-nums text-[#051647] dark:text-white">{money(goal.amount)}</p>
              </div>
              <Progress percent={goal.percent} />
              <p className="text-[11px] tabular-nums text-slate-500">Realizado {money(goal.realized)} · {goal.percent.toLocaleString("pt-BR")}%</p>
              {data.canEdit && (
                <div className="mt-auto flex justify-end gap-1.5">
                  <IconButton label="Editar" onClick={() => openEdit(goal)}><Pencil className="h-4 w-4" /></IconButton>
                  <IconButton label="Excluir" danger disabled={busy === goal.id} onClick={() => void remove(goal)}><Trash2 className="h-4 w-4" /></IconButton>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {draft && <GoalDialog draft={draft} onChange={setDraft} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); void load(); }} />}
    </section>
  );
}

function Progress({ percent }: { percent: number }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
      <div className="h-full rounded-full bg-[#C4D600] transition-[width] duration-500" style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
    </div>
  );
}

function IconButton({ label, onClick, children, danger, disabled }: { label: string; onClick: () => void; children: React.ReactNode; danger?: boolean; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick}
      className={`grid h-9 w-9 cursor-pointer place-items-center rounded-lg border border-slate-200 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 ${danger ? "text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10" : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-white/5"}`}>
      {children}
    </button>
  );
}

function GoalCard({ goal, storesSum, canEdit, busy, onEdit, onDelete }: { goal: GoalRow; storesSum: number; canEdit: boolean; busy: boolean; onEdit: () => void; onDelete: () => void }) {
  const remaining = Math.max(0, goal.amount - goal.realized);
  return (
    <article className="min-w-0 rounded-2xl bg-gradient-to-br from-[#07163B] to-[#0D255E] p-4 text-white shadow">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-white/70"><CalendarDays className="h-4 w-4 shrink-0 text-[#C4D600]" />{TYPE_LABEL[goal.periodType]} · {goal.label}</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums sm:text-3xl">{money(goal.amount)}</p>
          <p className="mt-0.5 text-xs text-white/70">Realizado na rede {money(goal.realized)} · <span className="font-bold text-[#C4D600]">{goal.percent.toLocaleString("pt-BR")}%</span>{remaining > 0 ? ` · faltam ${money(remaining)}` : " · meta batida"}</p>
        </div>
        {canEdit && (
          <div className="flex shrink-0 gap-1.5">
            <button type="button" onClick={onEdit} className={`${button} h-9 bg-white/10 px-3 text-white hover:bg-white/20`}><Pencil className="h-4 w-4" />Editar</button>
            <button type="button" onClick={onDelete} disabled={busy} className={`${button} h-9 bg-white/10 px-3 text-red-200 hover:bg-red-500/30`}><Trash2 className="h-4 w-4" />Excluir</button>
          </div>
        )}
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-[#C4D600]" style={{ width: `${Math.min(100, goal.percent)}%` }} /></div>
      <div className="mt-3 grid min-w-0 grid-cols-1 gap-2 text-xs sm:grid-cols-3">
        {goal.ordersTarget ? <p className="flex min-w-0 items-center gap-1.5 text-white/80"><ShoppingBag className="h-3.5 w-3.5 shrink-0" /><span className="truncate">Pedidos {goal.orders} de {goal.ordersTarget}</span></p> : null}
        {goal.ticketTarget ? <p className="flex min-w-0 items-center gap-1.5 text-white/80"><Receipt className="h-3.5 w-3.5 shrink-0" /><span className="truncate">Ticket {money(goal.ticket)} de {money(goal.ticketTarget)}</span></p> : null}
        <p className="flex min-w-0 items-start gap-1.5 text-white/70 sm:col-span-3">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 break-words">
            {storesSum > 0 ? `Soma das metas das lojas no mês: ${money(storesSum)}. ` : "Sem metas por loja neste mês. "}
            A Meta Geral é independente e não exige meta por loja ou vendedor; é ela que o /vendas/ao-vivo usa na visão da rede.
          </span>
        </p>
      </div>
    </article>
  );
}

function GoalDialog({ draft, onChange, onClose, onSaved }: { draft: Draft; onChange: (draft: Draft) => void; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => onChange({ ...draft, [key]: value });

  async function save() {
    setSaving(true);
    setError("");
    const payload = {
      periodType: draft.periodType, month: draft.month, date: draft.date, startDate: draft.startDate, endDate: draft.endDate,
      amount: draft.amount, ordersTarget: draft.ordersTarget || null, ticketTarget: draft.ticketTarget || null,
    };
    const response = await fetch(draft.id ? `/api/vendas/metas/geral/${draft.id}` : "/api/vendas/metas/geral", {
      method: draft.id ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as { error?: string } | null;
    setSaving(false);
    if (!response?.ok) return setError(body?.error ?? "Não foi possível salvar.");
    toast.success("Meta Geral salva", "Já vale no /vendas/ao-vivo para toda a rede.");
    onSaved();
  }

  return (
    <EntityDialog titleId="meta-geral" title={draft.id ? "Editar Meta Geral" : "Definir Meta Geral"} description="Meta única da rede, sem precisar de meta por loja ou vendedor." onClose={onClose} size="sheet">
      <form className="min-w-0 space-y-4 overflow-y-auto" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <div className={labelClass}>Período
          <div role="radiogroup" className="mt-1 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:grid-cols-4 dark:bg-white/5">
            {(["month", "day", "range", "daily_default"] as NetworkPeriodType[]).map((type) => (
              <button key={type} type="button" role="radio" aria-checked={draft.periodType === type} onClick={() => set("periodType", type)}
                className={`h-8 cursor-pointer rounded-lg text-xs font-semibold normal-case tracking-normal ${draft.periodType === type ? "bg-white text-[#051647] shadow-sm dark:bg-[#C4D600]" : "text-slate-500"}`}>{TYPE_LABEL[type]}</button>
            ))}
          </div>
        </div>
        {draft.periodType === "month" && <label className={labelClass}>Mês<input type="month" className={`${inputClass} mt-1`} value={draft.month} onChange={(event) => set("month", event.target.value)} /></label>}
        {draft.periodType === "day" && <label className={labelClass}>Dia<input type="date" className={`${inputClass} mt-1`} value={draft.date} onChange={(event) => set("date", event.target.value)} /></label>}
        {draft.periodType === "range" && (
          <div className="grid min-w-0 grid-cols-2 gap-3">
            <label className={labelClass}>Início<input type="date" className={`${inputClass} mt-1`} value={draft.startDate} onChange={(event) => set("startDate", event.target.value)} /></label>
            <label className={labelClass}>Fim<input type="date" className={`${inputClass} mt-1`} value={draft.endDate} onChange={(event) => set("endDate", event.target.value)} /></label>
          </div>
        )}
        {draft.periodType === "daily_default" && <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600 dark:bg-white/5 dark:text-slate-300">Vale para qualquer dia que não tenha meta própria (é a Meta do Dia do /vendas/ao-vivo).</p>}
        <label className={labelClass}>Valor da meta (R$)<MoneyInput className={`${inputClass} mt-1 text-right font-bold tabular-nums`} value={draft.amount} onValueChange={(value) => set("amount", value)} /></label>
        <div className="grid min-w-0 grid-cols-2 gap-3">
          <label className={labelClass}>Meta de pedidos<QuantityInput className={`${inputClass} mt-1 text-right tabular-nums`} value={draft.ordersTarget} onValueChange={(value) => set("ordersTarget", value)} placeholder="Opcional" /></label>
          <label className={labelClass}>Ticket médio (R$)<MoneyInput className={`${inputClass} mt-1 text-right tabular-nums`} value={draft.ticketTarget} onValueChange={(value) => set("ticketTarget", value)} placeholder="Opcional" /></label>
        </div>
        {error && <p role="alert" className="break-words rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3 dark:border-white/10">
          <button type="button" onClick={onClose} className={`${button} border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200`}>Cancelar</button>
          <button type="submit" disabled={saving || draft.amount <= 0} className={`${button} bg-[#051647] text-white hover:bg-[#002187] dark:bg-[#C4D600] dark:text-[#051647]`}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}Salvar meta
          </button>
        </div>
      </form>
    </EntityDialog>
  );
}
