"use client";

import { Gauge } from "lucide-react";
import type { EmailUsage } from "@/lib/email-marketing/limits";

export type EmailStats = { total: number; queued: number; sent: number; delivered: number; opened: number; clicked: number; bounced: number; complained: number; failed: number; skipped: number };

export type EmailCampaignRow = {
  id: string;
  name: string;
  subject: string;
  status: string;
  audience: { label?: string; selected?: number } | null;
  scheduledAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  note: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
  stats?: EmailStats;
};

export const STATUS_META: Record<string, { label: string; tone: string }> = {
  draft: { label: "Rascunho", tone: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
  preparing: { label: "Preparando", tone: "bg-blue-50 text-[#002187] dark:bg-blue-900/30 dark:text-blue-200" },
  scheduled: { label: "Agendada", tone: "bg-blue-50 text-[#002187] dark:bg-blue-900/30 dark:text-blue-200" },
  sending: { label: "Enviando", tone: "bg-[#002187]/10 text-[#002187] dark:text-[#C4D600]" },
  paused: { label: "Pausada", tone: "bg-[#F7915E]/20 text-[#9a3d12] dark:text-[#F7915E]" },
  sent: { label: "Enviada", tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300" },
  canceled: { label: "Cancelada", tone: "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400" },
};

export function StatusBadge({ status }: { status: string }) {
  const meta = STATUS_META[status] ?? STATUS_META.draft;
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${meta.tone}`}>{meta.label}</span>;
}

export const int = (value: number) => value.toLocaleString("pt-BR");
export const pct = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "—");
export const dateTime = (value: string | null | undefined) =>
  value ? new Date(value).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—";

/** Cota do plano do Resend: usado no mês e hoje, com barra. */
export function EmailUsageCard({ usage, compact = false }: { usage: EmailUsage | null; compact?: boolean }) {
  if (!usage) return <div className="h-24 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />;
  const monthCap = Math.max(1, usage.monthly);
  const dayCap = Math.max(1, usage.daily);
  const bar = (used: number, cap: number) => (
    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
      <div className={`h-full rounded-full ${used / cap >= 0.9 ? "bg-[#F7915E]" : "bg-[#002187] dark:bg-[#C4D600]"}`} style={{ width: `${Math.min(100, Math.round((used / cap) * 100))}%` }} />
    </div>
  );
  return (
    <section aria-label="Cota de e-mails" className={`rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-[#07194f] ${compact ? "p-3" : "p-4"}`}>
      <p className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white"><Gauge className="h-4 w-4 shrink-0 text-[#002187] dark:text-[#C4D600]" />Cota do plano (Resend)</p>
      <div className={`mt-3 grid gap-4 ${compact ? "grid-cols-2" : "grid-cols-1 sm:grid-cols-3"}`}>
        <div className="min-w-0">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Este mês</p>
          <p className="text-sm font-bold tabular-nums text-slate-900 dark:text-white">{int(usage.sentMonth)} <span className="font-normal text-slate-400">/ {int(usage.monthly)}</span></p>
          {bar(usage.sentMonth, monthCap)}
        </div>
        <div className="min-w-0">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Hoje</p>
          <p className="text-sm font-bold tabular-nums text-slate-900 dark:text-white">{int(usage.sentToday)} <span className="font-normal text-slate-400">/ {int(usage.daily)}</span></p>
          {bar(usage.sentToday, dayCap)}
        </div>
        {!compact && (
          <div className="min-w-0">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Disponível agora para campanhas</p>
            <p className="text-sm font-bold tabular-nums text-slate-900 dark:text-white">{int(usage.available)}</p>
            <p className="mt-1 break-words text-[10px] text-slate-400">{int(usage.reserve)} por mês ficam guardados para e-mails do sistema (recuperar senha). O que passar do limite espera a cota renovar e sai sozinho.</p>
          </div>
        )}
      </div>
    </section>
  );
}
