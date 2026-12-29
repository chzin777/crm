"use client";

import { useState } from "react";
import { ArrowRight, Loader2, Minus, Plus } from "lucide-react";
import { TierBadge } from "@/components/TierBadge";
import { applyScore, type TierThresholds } from "@/lib/scoring";

type Mode = "add" | "remove";

const QUICK_POINTS = [10, 25, 50, 100];
const QUICK_REASONS: Record<Mode, string[]> = {
  add: ["Indicou um amigo", "Avaliou a loja", "Cortesia", "Correção de pontos"],
  remove: ["Compra devolvida", "Pontos lançados em dobro", "Correção de pontos"],
};
/** Mesmo limite da rota /api/scoring/[contactId]. */
const MAX_POINTS = 100_000;

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-[#002187]/40 dark:focus-visible:ring-[#C4D600]/50";
const LABEL = "text-xs font-semibold text-slate-600 dark:text-slate-300";
const pts = (value: number) => value.toLocaleString("pt-BR");

function chip(active: boolean) {
  return `h-8 cursor-pointer rounded-full border px-3 text-xs font-semibold transition-colors ${FOCUS} ${active
    ? "border-[#002187] bg-[#002187]/10 text-[#002187] dark:border-[#C4D600] dark:bg-[#C4D600]/15 dark:text-[#C4D600]"
    : "border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/5"}`;
}

/** Ajuste manual de pontos: somar ou tirar, quanto, por quê, e como o saldo e o nível ficam antes de confirmar. */
export function ScoreAdjustForm({ score, tier, thresholds, onApply }: { score: number; tier: string; thresholds: TierThresholds; onApply: (delta: number, reason: string) => Promise<boolean> }) {
  const [mode, setMode] = useState<Mode>("add");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const points = Number(amount) || 0;
  const tooMany = points > MAX_POINTS;
  const delta = mode === "add" ? points : -points;
  const after = applyScore(score, delta, thresholds);
  const changed = points > 0 && !tooMany;
  const valid = changed && reason.trim().length > 0;
  const hint = tooMany
    ? `O máximo por ajuste é ${pts(MAX_POINTS)} pontos.`
    : points === 0 ? "Escolha quantos pontos."
    : !reason.trim() ? "Informe o motivo para continuar."
    : mode === "remove" && points > score ? "O saldo não fica negativo: vai para 0."
    : "";

  const pickMode = (next: Mode) => {
    if (next === mode) return;
    // Motivo pronto do outro modo não serve neste; o digitado pela pessoa fica.
    if (QUICK_REASONS[mode].includes(reason) && !QUICK_REASONS[next].includes(reason)) setReason("");
    setMode(next);
  };

  const submit = async () => {
    if (!valid || saving) return;
    setSaving(true);
    try {
      if (await onApply(delta, reason.trim())) { setAmount(""); setReason(""); }
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(event) => { event.preventDefault(); void submit(); }}
      aria-label="Ajuste manual de pontos"
      className="min-w-0 rounded-xl border border-slate-200 dark:border-slate-700"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-[#051647] dark:text-white">Ajustar pontos</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">Fica registrado no histórico com o seu nome.</p>
        </div>
        <div role="group" aria-label="Tipo de ajuste" className="grid w-full grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-white/5 sm:w-auto">
          {([["add", "Adicionar", Plus], ["remove", "Remover", Minus]] as const).map(([value, label, Icon]) => (
            <button key={value} type="button" aria-pressed={mode === value} onClick={() => pickMode(value)}
              className={`inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3.5 text-xs font-semibold transition-colors ${FOCUS} ${mode !== value
                ? "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                : value === "add" ? "bg-emerald-600 text-white" : "bg-red-600 text-white"}`}>
              <Icon className="h-3.5 w-3.5" aria-hidden />{label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 p-4 md:grid-cols-2 md:gap-6">
        <div className="min-w-0 space-y-2">
          <label htmlFor="score-adjust-points" className={LABEL}>Quantos pontos</label>
          <div className="relative">
            <span aria-hidden className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg font-bold ${mode === "add" ? "text-emerald-600 dark:text-emerald-300" : "text-red-600 dark:text-red-300"}`}>{mode === "add" ? "+" : "−"}</span>
            <input id="score-adjust-points" inputMode="numeric" autoComplete="off" value={amount} placeholder="0"
              onChange={(event) => setAmount(event.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 6))}
              className="h-11 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-12 text-lg font-bold tabular-nums text-slate-900 outline-none placeholder:text-slate-300 focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-600 dark:focus:border-[#C4D600]" />
            <span aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">pts</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_POINTS.map((value) => <button key={value} type="button" aria-pressed={points === value} onClick={() => setAmount(String(value))} className={chip(points === value)}>{value}</button>)}
          </div>
        </div>

        <div className="min-w-0 space-y-2">
          <label htmlFor="score-adjust-reason" className={LABEL}>Motivo</label>
          <input id="score-adjust-reason" autoComplete="off" value={reason} maxLength={200} placeholder="Escreva ou escolha abaixo" onChange={(event) => setReason(event.target.value)}
            className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]" />
          <div className="flex flex-wrap gap-1.5">
            {QUICK_REASONS[mode].map((value) => <button key={value} type="button" aria-pressed={reason === value} onClick={() => setReason(value)} className={chip(reason === value)}>{value}</button>)}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-b-xl border-t border-slate-100 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-white/[0.03] sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0" aria-live="polite">
          <div className="flex flex-wrap items-center gap-2 text-sm tabular-nums">
            <span className={changed ? "text-slate-500 dark:text-slate-400" : "font-bold text-[#051647] dark:text-white"}>{pts(score)} pts</span>
            <TierBadge tier={tier} />
            {changed && (
              <>
                <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" aria-label="passa para" />
                <span className="font-bold text-[#051647] dark:text-white">{pts(after.score)} pts</span>
                <TierBadge tier={after.tier} />
              </>
            )}
          </div>
          {hint && <p className={`mt-1 text-xs ${tooMany ? "text-red-600 dark:text-red-300" : "text-slate-500 dark:text-slate-400"}`}>{hint}</p>}
        </div>
        <button type="submit" disabled={!valid || saving}
          className={`inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#051647] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#002187] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#C4D600] dark:text-[#051647] ${FOCUS}`}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {!changed ? "Confirmar ajuste" : mode === "add" ? `Adicionar ${pts(points)} pts` : `Remover ${pts(points)} pts`}
        </button>
      </div>
    </form>
  );
}
