"use client";

import { useCallback, useEffect, useState } from "react";
import { Ban, Eye, Loader2, Pause, Play, Plus, RefreshCw, Send, Users, CheckCircle2, PhoneOff, Copy, Hourglass, AlertTriangle } from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useToast } from "@/components/ToastProvider";
import { usePermissions } from "@/hooks/usePermissions";
import { fillTemplate } from "@/lib/billing/rules";
import {
  BillingFiltersForm, PageHeader, StatusBadge, brDateTime, cardClass, defaultFilters, filtersBody, ghostButton, inputClass, labelClass, money, primaryButton, readJson, shiftDay, titleName, today,
  type FilterState,
} from "@/components/financeiro/shared";

type Campaign = {
  id: string; name: string; callNumber: number; templateName: string; status: string; pauseReason: string | null; allowSkip: boolean;
  createdAt: string; finishedAt: string | null; createdByName: string | null; counts: Record<string, number>;
};
type Preview = {
  summary: { found: number; eligible: number; invalidPhone: number; duplicate: number; notReady: number; amount: number };
  rule: { callNumber: number; daysOverdue: number; minIntervalDays: number };
  template: { name: string; language: string; body: string };
  sample: { name: string; params: string[] } | null;
  rows: { cpf: string; name: string; store: string; phone: string | null; status: string; reason: string | null; amount: number; daysLate: number; titles: number }[];
};

const CAMPAIGN_STATUS: Record<string, { label: string; className: string }> = {
  sending: { label: "Enviando", className: "bg-blue-50 text-[#002187] dark:bg-blue-500/10 dark:text-blue-300" },
  paused: { label: "Pausada", className: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300" },
  done: { label: "Concluída", className: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" },
  cancelled: { label: "Cancelada", className: "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-400" },
};

const sum = (counts: Record<string, number>, keys: string[]) => keys.reduce((total, key) => total + (counts[key] ?? 0), 0);

export default function CampanhasCobrancaPage() {
  const toast = useToast();
  const { can } = usePermissions();
  const canSend = can("financeiro.disparar");
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await readJson<{ campaigns: Campaign[] }>(await fetch("/api/financeiro/campanhas", { cache: "no-store" }));
      setCampaigns(data.campaigns);
    } catch (error) {
      toast.error("Campanhas de cobrança", error instanceof Error ? error.message : undefined);
      setCampaigns((current) => current ?? []);
    }
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  // Acompanha ao vivo enquanto houver campanha enviando.
  const sending = campaigns?.some((campaign) => campaign.status === "sending");
  useEffect(() => {
    if (!sending) return;
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [sending, load]);

  async function control(id: string, action: "pause" | "resume" | "cancel") {
    if (action === "cancel" && !window.confirm("Cancelar a campanha? Os envios pendentes não sairão.")) return;
    setBusy(id);
    try {
      await readJson(await fetch(`/api/financeiro/campanhas/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) }));
      await load();
    } catch (error) {
      toast.error("Não foi possível concluir", error instanceof Error ? error.message : undefined);
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="min-w-0 space-y-5 px-0 pb-6 pt-1 sm:p-8">
      <PageHeader title="Campanhas de Cobrança" description="Envio em lote da 1ª ou 2ª chamada com modelo aprovado, prévia antes do disparo e acompanhamento da entrega.">
        <button type="button" className={ghostButton} onClick={() => void load()}><RefreshCw className="h-3.5 w-3.5" />Atualizar</button>
        {canSend && <button type="button" className={primaryButton} onClick={() => setCreating(true)}><Plus className="h-3.5 w-3.5" />Nova campanha</button>}
      </PageHeader>

      {!campaigns ? (
        <div className="flex justify-center py-16"><LoadingSpinner label="Carregando campanhas" /></div>
      ) : !campaigns.length ? (
        <div className={`${cardClass} py-10 text-center text-sm text-slate-500`}>Nenhuma campanha de cobrança ainda.</div>
      ) : (
        <div className="grid min-w-0 grid-cols-1 items-stretch gap-3 xl:grid-cols-2">
          {campaigns.map((campaign) => {
            const queued = sum(campaign.counts, ["pending", "sending", "sent", "delivered", "read", "failed", "cancelled"]);
            const done = sum(campaign.counts, ["sent", "delivered", "read", "failed", "cancelled"]);
            const status = CAMPAIGN_STATUS[campaign.status] ?? CAMPAIGN_STATUS.done;
            return (
              <article key={campaign.id} className={`${cardClass} flex h-full flex-col gap-3`}>
                <header className="flex min-w-0 items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="line-clamp-2 break-words text-sm font-bold text-slate-900 dark:text-white">{campaign.name}</h2>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">{campaign.callNumber}ª chamada · {campaign.templateName} · {brDateTime(campaign.createdAt)}{campaign.createdByName ? ` · ${campaign.createdByName}` : ""}</p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.className}`}>{status.label}</span>
                </header>
                {campaign.pauseReason && <p className="break-words rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">{campaign.pauseReason}</p>}
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
                  <div className="h-full rounded-full bg-[#C4D600] transition-[width]" style={{ width: `${queued ? Math.round((done / queued) * 100) : 100}%` }} />
                </div>
                <div className="grid min-w-0 grid-cols-3 gap-2 text-center sm:grid-cols-6">
                  <Count label="Na fila" value={sum(campaign.counts, ["pending", "sending"])} />
                  <Count label="Enviados" value={sum(campaign.counts, ["sent", "delivered", "read"])} />
                  <Count label="Entregues" value={sum(campaign.counts, ["delivered", "read"])} />
                  <Count label="Lidos" value={campaign.counts.read ?? 0} />
                  <Count label="Falhas" value={campaign.counts.failed ?? 0} tone="bad" />
                  <Count label="Bloqueados" value={sum(campaign.counts, ["ignored_invalid_phone", "ignored_duplicate", "ignored_not_ready"])} tone="warn" />
                </div>
                {canSend && (campaign.status === "sending" || campaign.status === "paused") && (
                  <div className="mt-auto flex flex-wrap justify-end gap-2 pt-1">
                    {campaign.status === "sending"
                      ? <button type="button" className={ghostButton} disabled={busy === campaign.id} onClick={() => void control(campaign.id, "pause")}><Pause className="h-3.5 w-3.5" />Pausar</button>
                      : <button type="button" className={ghostButton} disabled={busy === campaign.id} onClick={() => void control(campaign.id, "resume")}><Play className="h-3.5 w-3.5" />Retomar</button>}
                    <button type="button" className={`${ghostButton} text-red-600 dark:text-red-400`} disabled={busy === campaign.id} onClick={() => void control(campaign.id, "cancel")}><Ban className="h-3.5 w-3.5" />Cancelar</button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {creating && <NewCampaignDialog onClose={() => setCreating(false)} onCreated={() => { setCreating(false); void load(); }} />}
    </main>
  );
}

function Count({ label, value, tone }: { label: string; value: number; tone?: "bad" | "warn" }) {
  return (
    <div className="min-w-0 rounded-lg bg-slate-50 px-1 py-1.5 dark:bg-white/5">
      <p className={`text-sm font-bold ${tone === "bad" && value ? "text-red-600" : tone === "warn" && value ? "text-[#b4521f] dark:text-[#F7915E]" : "text-slate-900 dark:text-white"}`}>{value}</p>
      <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">{label}</p>
    </div>
  );
}

function NewCampaignDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(`Cobrança ${today().split("-").reverse().join("/")}`);
  const [callNumber, setCallNumber] = useState<1 | 2>(1);
  const [allowSkip, setAllowSkip] = useState(false);
  const [filters, setFilters] = useState<FilterState>(() => ({ ...defaultFilters(), dueTo: shiftDay(today(), -1) }));
  const [stores, setStores] = useState<{ code: string; name: string }[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/financeiro/clientes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filters: filtersBody(defaultFilters()) }) })
      .then((response) => readJson<{ stores: { code: string; name: string }[] }>(response))
      .then((data) => { if (active) setStores(data.stores); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  // Qualquer mudança invalida a prévia: o disparo só sai depois de ver os números atualizados.
  useEffect(() => { setPreview(null); }, [callNumber, allowSkip, filters]);

  const body = () => JSON.stringify({ name, callNumber, allowSkip: callNumber === 2 && allowSkip, filters: filtersBody(filters) });

  async function runPreview() {
    setLoading(true);
    setError("");
    try {
      setPreview(await readJson<Preview>(await fetch("/api/financeiro/campanhas/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: body() })));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Não foi possível gerar a prévia.");
    } finally {
      setLoading(false);
    }
  }

  async function dispatch() {
    if (!preview?.summary.eligible) return;
    if (!window.confirm(`Enviar a ${callNumber}ª chamada para ${preview.summary.eligible} cliente(s)?`)) return;
    setSending(true);
    setError("");
    try {
      await readJson(await fetch("/api/financeiro/campanhas", { method: "POST", headers: { "Content-Type": "application/json" }, body: body() }));
      toast.success("Campanha iniciada", `${preview.summary.eligible} envio(s) na fila`);
      onCreated();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Não foi possível iniciar.");
    } finally {
      setSending(false);
    }
  }

  return (
    <EntityDialog titleId="nova-campanha-cobranca" title="Nova campanha de cobrança" description="Filtre os clientes, confira a prévia e dispare." onClose={onClose} size="xl">
      <div className="min-w-0 space-y-4 overflow-y-auto overflow-x-hidden pr-0.5">
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
          <label className={`${labelClass} sm:col-span-2`}>Nome<input className={`${inputClass} mt-1`} value={name} maxLength={120} onChange={(event) => setName(event.target.value)} /></label>
          <div className={labelClass}>Chamada
            <div className="mt-1 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-white/5">
              {([1, 2] as const).map((number) => (
                <button key={number} type="button" onClick={() => setCallNumber(number)} className={`h-7 cursor-pointer rounded-md text-xs font-semibold normal-case tracking-normal ${callNumber === number ? "bg-white text-[#051647] shadow-sm dark:bg-[#C4D600]" : "text-slate-500"}`}>{number}ª chamada</button>
              ))}
            </div>
          </div>
        </div>
        {callNumber === 2 && (
          <label className="flex min-w-0 cursor-pointer items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
            <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[#F7915E]" checked={allowSkip} onChange={(event) => setAllowSkip(event.target.checked)} />
            <span className="min-w-0 break-words">Permitir 2ª chamada sem a 1ª enviada antes (ignora ordem e intervalo mínimo da régua).</span>
          </label>
        )}

        <BillingFiltersForm value={filters} onChange={setFilters} stores={stores} />

        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={ghostButton} disabled={loading} onClick={() => void runPreview()}>
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}Pré-visualizar
          </button>
        </div>

        {error && <p className="flex items-start gap-2 break-words rounded-lg bg-red-50 p-2.5 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-300"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{error}</p>}

        {preview && (
          <div className="min-w-0 space-y-3">
            <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-5">
              <Stat icon={Users} label="Encontrados" value={preview.summary.found} />
              <Stat icon={CheckCircle2} label="Elegíveis" value={preview.summary.eligible} tone="good" />
              <Stat icon={PhoneOff} label="Número inválido" value={preview.summary.invalidPhone} tone="warn" />
              <Stat icon={Copy} label="Duplicados" value={preview.summary.duplicate} tone="warn" />
              <Stat icon={Hourglass} label="Fora da régua" value={preview.summary.notReady} />
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Valor a cobrar: <strong>{money(preview.summary.amount)}</strong> · Régua: atraso mín. {preview.rule.daysOverdue} dia(s)
              {preview.rule.callNumber === 2 ? ` · ${preview.rule.minIntervalDays} dia(s) após a 1ª` : ""} · Modelo {preview.template.name}
            </p>
            {preview.sample && (
              <div className="min-w-0 rounded-xl bg-[#e7f6d9] p-3 text-xs leading-relaxed text-slate-800 dark:bg-white/5 dark:text-slate-200">
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Exemplo · {titleName(preview.sample.name)}</p>
                <p className="whitespace-pre-wrap break-words">{fillTemplate(preview.template.body, preview.sample.params)}</p>
              </div>
            )}
            <ul className="max-h-64 min-w-0 space-y-1 overflow-y-auto">
              {preview.rows.map((row) => (
                <li key={row.cpf} className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs dark:bg-white/5">
                  <span className="min-w-0 flex-1 truncate font-medium text-slate-800 dark:text-slate-100">{titleName(row.name)}</span>
                  <span className="text-slate-500">{money(row.amount)} · {row.daysLate}d</span>
                  <span className="flex min-w-0 max-w-full items-center gap-1"><StatusBadge status={row.status === "eligible" ? "pending" : row.status} /></span>
                  {row.reason && <span className="w-full min-w-0 break-words text-[10px] text-slate-400">{row.reason}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <button type="button" className={ghostButton} onClick={onClose}>Fechar</button>
          <button type="button" className={primaryButton} disabled={!preview?.summary.eligible || sending} onClick={() => void dispatch()}>
            {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            Disparar{preview?.summary.eligible ? ` (${preview.summary.eligible})` : ""}
          </button>
        </div>
      </div>
    </EntityDialog>
  );
}

function Stat({ icon: Icon, label, value, tone }: { icon: typeof Users; label: string; value: number; tone?: "good" | "warn" }) {
  const color = tone === "good" ? "text-emerald-700 dark:text-emerald-300" : tone === "warn" && value ? "text-[#b4521f] dark:text-[#F7915E]" : "text-slate-900 dark:text-white";
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-700">
      <Icon className={`h-4 w-4 shrink-0 ${color}`} />
      <div className="min-w-0">
        <p className={`text-sm font-bold ${color}`}>{value}</p>
        <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">{label}</p>
      </div>
    </div>
  );
}
