"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight, CalendarClock, CheckCircle2, Copy, Flag, Info, Loader2, PhoneOff, Phone, RefreshCw, Save, Search, Send, TriangleAlert, Users,
} from "lucide-react";
import { useToast } from "@/components/ToastProvider";
import { usePermissions } from "@/hooks/usePermissions";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { TEMPLATE_VARIABLES, fillTemplate, type PlanSummary, type TemplateVariable } from "@/lib/billing/rules";
import { buildTimeline, stageShortcuts, timelineWarnings, triggerLabel, type PipelineCard, type PipelineStageId } from "@/lib/billing/pipeline";
import {
  BillingFiltersForm, FilterToggle, PageHeader, brDate, cardClass, defaultFilters, filtersBody, ghostButton, inputClass, labelClass, money, primaryButton, readJson, titleName,
  type FilterState,
} from "@/components/financeiro/shared";

type Stage = { callNumber: 1 | 2; name: string; templateName: string | null; templateLanguage: string; daysOverdue: number; minIntervalDays: number; variables: TemplateVariable[]; isActive: boolean };
type Template = { name: string; language: string; category: string; body: string; params: number };
type Indicators = PlanSummary & { dispatched: number };
type Column = { id: PipelineStageId; title: string; hint: string; customers: number; titles: number; amount: number; cards: PipelineCard[] };
type PipelineData = { stages: Stage[]; indicators: Record<string, Indicators>; columns: Column[]; criticalDays: number; stores: { code: string; name: string }[] };
type ReguaTab = "regua" | "chamadas" | "timeline";

const REGUA_TABS: { id: ReguaTab; label: string; description: string }[] = [
  { id: "regua", label: "Régua", description: "Regras e gatilhos de cobrança" },
  { id: "chamadas", label: "Chamadas", description: "Modelos e mensagens das etapas" },
  { id: "timeline", label: "Timeline", description: "Andamento operacional e pipeline" },
];

const SAMPLE: Record<TemplateVariable, string> = {
  nome: "Maria", nome_completo: "Maria Souza", loja: "Óticas Brasil Centro", valor: "R$ 334,00", vencimento: "29/11/2026", dias_atraso: "12", referencia: "936/6", parcelas: "1",
};
const int = (value: number) => value.toLocaleString("pt-BR");

export default function ReguaPage() {
  const toast = useToast();
  const { can } = usePermissions();
  const canEdit = can("financeiro.regua");
  const canSend = can("financeiro.disparar");
  const [stages, setStages] = useState<Stage[] | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templatesError, setTemplatesError] = useState("");
  const [saving, setSaving] = useState<number | null>(null);
  const [filters, setFilters] = useState<FilterState>(defaultFilters);
  const [applied, setApplied] = useState<FilterState>(defaultFilters);
  const [showFilters, setShowFilters] = useState(false);
  const [pipeline, setPipeline] = useState<PipelineData | null>(null);
  const [pipelineLoading, setPipelineLoading] = useState(false);
  const [pipelineError, setPipelineError] = useState("");
  const [activeTab, setActiveTab] = useState<ReguaTab>("regua");

  const loadPipeline = useCallback(async (next: FilterState) => {
    setPipelineLoading(true);
    setPipelineError("");
    try {
      setPipeline(await readJson<PipelineData>(await fetch("/api/financeiro/regua/pipeline", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filters: filtersBody(next) }) })));
    } catch (error) {
      setPipelineError(error instanceof Error ? error.message : "Não foi possível montar o pipeline.");
    } finally {
      setPipelineLoading(false);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await readJson<{ stages: Stage[] }>(await fetch("/api/financeiro/regua", { cache: "no-store" }));
      setStages(data.stages);
    } catch (error) {
      toast.error("Régua de cobrança", error instanceof Error ? error.message : undefined);
    }
    try {
      const data = await readJson<{ templates: Template[] }>(await fetch("/api/financeiro/templates", { cache: "no-store" }));
      setTemplates(data.templates);
    } catch (error) {
      setTemplatesError(error instanceof Error ? error.message : "Modelos indisponíveis.");
    }
  }, [toast]);

  useEffect(() => { void load(); void loadPipeline(defaultFilters()); }, [load, loadPipeline]);

  const update = (callNumber: number, patch: Partial<Stage>) => setStages((list) => list?.map((stage) => (stage.callNumber === callNumber ? { ...stage, ...patch } : stage)) ?? null);

  async function save(stage: Stage) {
    setSaving(stage.callNumber);
    try {
      const data = await readJson<{ stages: Stage[] }>(await fetch("/api/financeiro/regua", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(stage) }));
      setStages(data.stages);
      toast.success(`${stage.name} salva`);
      void loadPipeline(applied);
    } catch (error) {
      toast.error("Não foi possível salvar", error instanceof Error ? error.message : undefined);
    } finally {
      setSaving(null);
    }
  }

  const apply = (next: FilterState) => { setApplied(next); void loadPipeline(next); };
  const timeline = useMemo(() => (stages ? buildTimeline(stages) : []), [stages]);
  const warnings = useMemo(() => (stages ? timelineWarnings(stages) : []), [stages]);
  // Atalhos levam junto o filtro de loja/vencimento aplicado aqui.
  const scope = useMemo(() => {
    const query = new URLSearchParams({ dueFrom: applied.dueFrom, dueTo: applied.dueTo });
    if (applied.stores[0]) query.set("store", applied.stores[0]);
    return query.toString();
  }, [applied]);

  return (
    <main className="min-w-0 space-y-6 px-0 pb-6 pt-1 sm:p-8">
      <PageHeader title="Régua de Cobrança" description="Linha do tempo das chamadas (modelo aprovado na Meta, fora da janela de 24 h) e o pipeline dos clientes em cada etapa.">
        {activeTab === "timeline" && (
          <>
            <FilterToggle open={showFilters} onClick={() => setShowFilters((open) => !open)} />
            <button type="button" className={ghostButton} disabled={pipelineLoading} onClick={() => void loadPipeline(applied)}>
              <RefreshCw className={`h-3.5 w-3.5 ${pipelineLoading ? "animate-spin" : ""}`} />Atualizar
            </button>
          </>
        )}
      </PageHeader>

      <nav aria-label="Seções da régua de cobrança" className="grid min-w-0 grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-white/[0.03]" role="tablist">
        {REGUA_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`regua-tab-${tab.id}`}
            aria-controls={`regua-panel-${tab.id}`}
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`min-w-0 cursor-pointer rounded-lg px-2 py-2 text-center text-xs font-bold transition-colors sm:px-3 ${activeTab === tab.id ? "bg-[#051647] text-white shadow-sm dark:bg-[#C4D600] dark:text-[#051647]" : "text-slate-600 hover:bg-white hover:text-[#051647] dark:text-slate-300 dark:hover:bg-white/5 dark:hover:text-white"}`}
          >
            <span className="block">{tab.label}</span>
            <span className={`mt-0.5 hidden truncate text-[10px] sm:block ${activeTab === tab.id ? "text-white/70 dark:text-[#051647]/70" : "text-slate-400"}`}>{tab.description}</span>
          </button>
        ))}
      </nav>

      {showFilters && activeTab === "timeline" && (
        <section className={`${cardClass} space-y-3`}>
          <BillingFiltersForm value={filters} onChange={setFilters} stores={pipeline?.stores ?? []} showSearch={false} />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={ghostButton} onClick={() => { const next = defaultFilters(); setFilters(next); apply(next); }}>Limpar</button>
            <button type="button" className={primaryButton} disabled={pipelineLoading} onClick={() => apply(filters)}><Search className="h-3.5 w-3.5" />Aplicar</button>
          </div>
        </section>
      )}

      {activeTab === "regua" && (
        <section role="tabpanel" id="regua-panel-regua" aria-labelledby="regua-tab-regua" aria-label="Configuração da régua" className="min-w-0 space-y-4">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#051647] dark:text-white">Configuração geral das regras</h2>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Defina os gatilhos, intervalos e etapas ativos.</p>
            </div>
          </div>
          {warnings.map((warning) => (
            <p key={warning} role="status" className="flex items-start gap-2 rounded-lg border border-[#F7915E]/40 bg-[#F7915E]/10 px-3 py-2 text-xs text-[#9a3d12] dark:text-[#F7915E]"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />{warning}</p>
          ))}
          {!stages ? (
            <div className="flex justify-center py-16"><LoadingSpinner label="Carregando régua" /></div>
          ) : (
            <div className="grid min-w-0 gap-3 lg:grid-cols-2">
              {stages.map((stage) => (
                <RuleCard
                  key={stage.callNumber}
                  stage={stage}
                  effectiveDay={timeline.find((mark) => mark.kind === "call" && mark.stage?.callNumber === stage.callNumber)?.day ?? stage.daysOverdue}
                  canEdit={canEdit}
                  saving={saving === stage.callNumber}
                  onChange={(patch) => update(stage.callNumber, patch)}
                  onSave={() => void save(stage)}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === "chamadas" && (
        <section role="tabpanel" id="regua-panel-chamadas" aria-labelledby="regua-tab-chamadas" aria-label="Templates das chamadas" className="min-w-0 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-[#051647] dark:text-white">Chamadas e mensagens aprovadas</h2>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Configure o template Meta, as variáveis e a pré-visualização de cada etapa.</p>
          </div>
          {!stages ? (
            <div className="flex justify-center py-16"><LoadingSpinner label="Carregando chamadas" /></div>
          ) : (
            <div className="grid min-w-0 gap-3 lg:grid-cols-2">
              {stages.map((stage) => (
                <CallCard
                  key={stage.callNumber}
                  stage={stage}
                  templates={templates}
                  templatesError={templatesError}
                  canEdit={canEdit}
                  saving={saving === stage.callNumber}
                  campaignHref={canSend ? `/financeiro/campanhas?nova=1&call=${stage.callNumber}&${scope}` : null}
                  onChange={(patch) => update(stage.callNumber, patch)}
                  onSave={() => void save(stage)}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === "timeline" && (
        <section role="tabpanel" id="regua-panel-timeline" aria-labelledby="regua-tab-timeline" aria-label="Timeline e pipeline" className="min-w-0 space-y-6">
          <section aria-label="Linha do tempo da régua" className="min-w-0 space-y-3">
            <div className="flex min-w-0 items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-bold text-[#051647] dark:text-white"><CalendarClock className="h-4 w-4 text-[#002187] dark:text-[#C4D600]" />Linha do tempo</h2>
              <p className="hidden text-[11px] text-slate-500 sm:block dark:text-slate-400">Cada título recebe cada chamada uma única vez; números inválidos nunca entram na fila.</p>
            </div>
            {warnings.map((warning) => (
              <p key={warning} role="status" className="flex items-start gap-2 rounded-lg border border-[#F7915E]/40 bg-[#F7915E]/10 px-3 py-2 text-xs text-[#9a3d12] dark:text-[#F7915E]"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />{warning}</p>
            ))}
            {!stages ? (
              <div className="flex justify-center py-16"><LoadingSpinner label="Carregando régua" /></div>
            ) : (
              <ol className="relative grid min-w-0 gap-4 border-l-2 border-dashed border-slate-200 pl-4 lg:grid-flow-col lg:auto-cols-fr lg:border-l-0 lg:pl-0 dark:border-white/10">
                <span aria-hidden className="absolute left-0 right-0 top-[18px] hidden border-t-2 border-dashed border-slate-200 lg:block dark:border-white/10" />
                {timeline.map((mark) => (
                  <li key={mark.kind === "due" ? "due" : `call-${mark.stage!.callNumber}`} className={`relative min-w-0 ${mark.kind === "due" ? "lg:max-w-[180px]" : ""}`}>
                    <span aria-hidden className={`absolute -left-[23px] top-3 h-3 w-3 rounded-full ring-4 ring-white lg:static lg:mb-3 lg:block lg:h-4 lg:w-4 dark:ring-[#051647] ${mark.kind === "due" ? "bg-[#F7915E]" : mark.stage!.isActive ? "bg-[#C4D600]" : "bg-slate-300 dark:bg-slate-600"}`} />
                    {mark.kind === "due" ? (
                      <div className={`${cardClass} p-3`}>
                        <p className="flex items-center gap-1.5 text-xs font-bold text-[#051647] dark:text-white"><Flag className="h-3.5 w-3.5 text-[#F7915E]" />Vencimento</p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Dia 0 do título. Antes dele: lembrete; depois: cobrança.</p>
                      </div>
                    ) : (
                      <TimelineStage stage={mark.stage as Stage} effectiveDay={mark.day} indicators={pipeline?.indicators[String(mark.stage!.callNumber)] ?? null} loadingIndicators={pipelineLoading} campaignHref={canSend ? `/financeiro/campanhas?nova=1&call=${mark.stage!.callNumber}&${scope}` : null} />
                    )}
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section aria-label="Pipeline de cobrança" className="min-w-0 space-y-3">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold text-[#051647] dark:text-white"><Users className="h-4 w-4 text-[#002187] dark:text-[#C4D600]" />Pipeline de cobrança</h2>
          {pipeline && (
            <p className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {int(pipeline.columns.filter((column) => column.id !== "paid").reduce((sum, column) => sum + column.customers, 0))} clientes em aberto ·{" "}
              {money(pipeline.columns.filter((column) => column.id !== "paid").reduce((sum, column) => sum + column.amount, 0))}
            </p>
          )}
        </div>
        {pipelineError && <p role="alert" className="flex items-start gap-2 rounded-lg bg-red-50 p-2.5 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-300"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />{pipelineError}</p>}
        {!pipeline ? (
          pipelineLoading && <div className="flex justify-center py-16"><LoadingSpinner label="Consultando títulos no VMSet" /></div>
        ) : (
          <div className={`flex min-w-0 snap-x flex-nowrap gap-3 overflow-x-auto overscroll-x-contain scroll-smooth pb-3 transition-opacity ${pipelineLoading ? "opacity-60" : ""}`}>
            {pipeline.columns.map((column) => (
              <PipelineColumn key={column.id} column={column} criticalDays={pipeline.criticalDays} scope={scope} canSend={canSend} />
            ))}
          </div>
        )}
      </section>

      <div className={`${cardClass} flex min-w-0 items-start gap-3 text-xs text-slate-600 dark:text-slate-300`}>
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#002187] dark:text-[#C4D600]" />
        <p className="min-w-0 break-words">
          A 2ª chamada só sai para títulos que já receberam a 1ª e depois do intervalo mínimo. &quot;Regularizado&quot; mostra quem foi cobrado e cujos títulos
          saíram do aberto no VMSet (pagos ou baixados). Os envios são feitos em <strong>Campanhas de Cobrança</strong>.
        </p>
      </div>
        </section>
      )}
    </main>
  );
}

const COLUMN_ACCENT: Record<PipelineStageId, string> = {
  pre_due: "border-t-sky-400",
  call1: "border-t-[#002187] dark:border-t-indigo-400",
  waiting2: "border-t-slate-400",
  call2: "border-t-[#F7915E]",
  critical: "border-t-red-500",
  paid: "border-t-[#C4D600]",
};

function PipelineColumn({ column, criticalDays, scope, canSend }: { column: Column; criticalDays: number; scope: string; canSend: boolean }) {
  const shortcut = stageShortcuts(column.id, criticalDays);
  return (
    <div className={`flex w-[82vw] max-w-[300px] shrink-0 snap-start flex-col rounded-2xl border border-t-4 border-slate-200 bg-slate-50/70 sm:w-[280px] dark:border-white/10 dark:bg-white/[0.03] ${COLUMN_ACCENT[column.id]}`}>
      <header className="space-y-1 border-b border-slate-200/70 px-3 py-2.5 dark:border-white/5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="min-w-0 truncate text-sm font-bold text-[#051647] dark:text-white">{column.title}</h3>
          <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-xs font-bold tabular-nums text-slate-600 ring-1 ring-slate-200 dark:bg-white/10 dark:text-slate-200 dark:ring-white/10">{int(column.customers)}</span>
        </div>
        <p className="text-base font-bold tabular-nums text-slate-900 dark:text-white">{money(column.amount)}</p>
        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">{int(column.titles)} título(s) · {column.hint}</p>
        {(shortcut.query || (shortcut.call && canSend)) && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {shortcut.query && <Link href={`/financeiro/inadimplentes?${shortcut.query}&${scope}`} className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 dark:text-slate-200">Ver lista<ArrowRight className="h-3 w-3" /></Link>}
            {shortcut.call && canSend && <Link href={`/financeiro/campanhas?nova=1&call=${shortcut.call}&${shortcut.query}&${scope}`} className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-[#051647] px-2 text-[11px] font-semibold text-white hover:bg-[#002187] dark:bg-[#C4D600] dark:text-[#051647]"><Send className="h-3 w-3" />Campanha {shortcut.call}ª</Link>}
          </div>
        )}
      </header>
      <div className="max-h-[60vh] min-h-24 space-y-2 overflow-y-auto overscroll-contain p-2">
        {column.cards.map((card) => (
          <article key={`${column.id}-${card.cpf}`} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 shadow-sm dark:border-white/10 dark:bg-[#07194f]">
            <div className="flex min-w-0 items-start justify-between gap-2">
              <p className="min-w-0 break-words text-sm font-semibold text-[#051647] dark:text-white">{titleName(card.name)}</p>
              <span className="shrink-0 text-sm font-bold tabular-nums text-slate-900 dark:text-white">{money(card.amount)}</span>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">{card.store || "Loja não informada"} · {card.titles} título(s)</p>
            <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5 text-[10px]">
              {column.id !== "paid" && (
                <span className={`rounded-full px-2 py-0.5 font-semibold ${card.daysLate > 0 ? "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300" : "bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300"}`}>
                  {card.daysLate > 0 ? `${card.daysLate}d de atraso` : `vence ${brDate(card.oldestDue)}`}
                </span>
              )}
              {column.id !== "paid" && (
                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${card.phoneValid ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" : "bg-[#F7915E]/15 text-[#b4521f] dark:text-[#F7915E]"}`}>
                  {card.phoneValid ? <Phone className="h-3 w-3" /> : <PhoneOff className="h-3 w-3" />}{card.phoneValid ? "WhatsApp ok" : "número inválido"}
                </span>
              )}
              {card.callStatus && <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300">{card.callStatus}</span>}
            </div>
          </article>
        ))}
        {column.customers > column.cards.length && <p className="px-2 py-1 text-center text-[11px] text-slate-500">+ {int(column.customers - column.cards.length)} cliente(s) · use &quot;Ver lista&quot;</p>}
        {!column.cards.length && <p className="px-2 py-6 text-center text-xs text-slate-400">Ninguém nesta etapa.</p>}
      </div>
    </div>
  );
}

function RuleCard({ stage, effectiveDay, canEdit, saving, onChange, onSave }: {
  stage: Stage; effectiveDay: number; canEdit: boolean; saving: boolean; onChange: (patch: Partial<Stage>) => void; onSave: () => void;
}) {
  const before = stage.daysOverdue < 0;
  const setTrigger = (direction: "before" | "after", days: number) => onChange({ daysOverdue: direction === "before" ? -Math.min(30, Math.abs(days)) : Math.abs(days) });
  return (
    <section className={`${cardClass} flex min-w-0 flex-col gap-4`} aria-label={`Regras da ${stage.name}`}>
      <header className="flex min-w-0 items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#051647] text-sm font-bold text-[#C4D600]">{stage.callNumber}ª</span>
          <div className="min-w-0">
            <input aria-label="Nome da etapa" disabled={!canEdit} value={stage.name} maxLength={60} onChange={(event) => onChange({ name: event.target.value })} className="w-full min-w-0 truncate rounded-md bg-transparent text-base font-bold text-slate-900 outline-none focus:bg-slate-50 dark:text-white dark:focus:bg-white/5" />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{triggerLabel(stage.daysOverdue)}{stage.callNumber === 2 && effectiveDay !== stage.daysOverdue ? ` · efetivo no dia ${effectiveDay}` : ""}</p>
          </div>
        </div>
        <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <input type="checkbox" className="h-4 w-4 cursor-pointer accent-[#002187]" checked={stage.isActive} disabled={!canEdit} onChange={(event) => onChange({ isActive: event.target.checked })} />Ativa
        </label>
      </header>
      <fieldset disabled={!canEdit} className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
        <div className={labelClass}>Gatilho
          <div className="mt-1 flex min-w-0 gap-1.5">
            <input inputMode="numeric" aria-label="Dias do gatilho" className={`${inputClass} w-16 shrink-0`} value={String(Math.abs(stage.daysOverdue))} onChange={(event) => setTrigger(before ? "before" : "after", Number(event.target.value.replace(/\D/g, "") || 0))} />
            <select aria-label="Antes ou depois do vencimento" className={`${inputClass} cursor-pointer`} value={before ? "before" : "after"} onChange={(event) => setTrigger(event.target.value as "before" | "after", stage.daysOverdue)}>
              <option value="after">dias após o vencimento</option>
              {stage.callNumber === 1 && <option value="before">dias antes do vencimento</option>}
            </select>
          </div>
        </div>
        {stage.callNumber === 2 ? (
          <label className={labelClass}>Intervalo mínimo após a 1ª (dias)
            <input inputMode="numeric" className={`${inputClass} mt-1`} value={String(stage.minIntervalDays)} onChange={(event) => onChange({ minIntervalDays: Number(event.target.value.replace(/\D/g, "") || 0) })} />
          </label>
        ) : (
          <div className="flex min-w-0 items-end rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-500 dark:bg-white/5 dark:text-slate-400"><CalendarClock className="mr-1.5 h-3.5 w-3.5 shrink-0" />Primeira etapa: sem intervalo anterior</div>
        )}
      </fieldset>
      <div className="mt-auto flex justify-end">
        {canEdit && <button type="button" className={primaryButton} disabled={saving} onClick={onSave}>{saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}Salvar regra</button>}
      </div>
    </section>
  );
}

function CallCard({ stage, templates, templatesError, canEdit, saving, campaignHref, onChange, onSave }: {
  stage: Stage; templates: Template[]; templatesError: string; canEdit: boolean; saving: boolean; campaignHref: string | null;
  onChange: (patch: Partial<Stage>) => void; onSave: () => void;
}) {
  const template = templates.find((item) => item.name === stage.templateName && item.language === stage.templateLanguage) ?? null;
  const preview = useMemo(() => (template ? fillTemplate(template.body, stage.variables.map((key) => SAMPLE[key])) : ""), [template, stage.variables]);
  function pickTemplate(value: string) {
    const [name, language] = value.split("|");
    const next = templates.find((item) => item.name === name && item.language === language);
    if (!next) return onChange({ templateName: null });
    const variables = Array.from({ length: next.params }, (_, index) => stage.variables[index] ?? TEMPLATE_VARIABLES[index % TEMPLATE_VARIABLES.length].key);
    onChange({ templateName: next.name, templateLanguage: next.language, variables });
  }
  return (
    <section className={`${cardClass} flex min-w-0 flex-col gap-3`} aria-label={`Template da ${stage.name}`}>
      <header className="flex min-w-0 items-center gap-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#051647] text-sm font-bold text-[#C4D600]">{stage.callNumber}ª</span>
        <div className="min-w-0"><h3 className="truncate text-base font-bold text-slate-900 dark:text-white">{stage.name}</h3><p className="text-[11px] text-slate-500 dark:text-slate-400">Chamada fora da janela de 24 horas</p></div>
      </header>
      <fieldset disabled={!canEdit} className="grid min-w-0 gap-3">
        <label className={labelClass}>Modelo aprovado (Meta)
          <select className={`${inputClass} mt-1 cursor-pointer`} value={stage.templateName ? `${stage.templateName}|${stage.templateLanguage}` : ""} onChange={(event) => pickTemplate(event.target.value)}>
            <option value="">Selecione um modelo</option>
            {stage.templateName && !template && <option value={`${stage.templateName}|${stage.templateLanguage}`}>{stage.templateName} (não aprovado / indisponível)</option>}
            {templates.map((item) => <option key={`${item.name}|${item.language}`} value={`${item.name}|${item.language}`}>{item.name} · {item.language}</option>)}
          </select>
          {templatesError && <span className="mt-1 block normal-case tracking-normal text-red-600">{templatesError}</span>}
        </label>
        {template && (
          <>
            <div className="grid min-w-0 grid-cols-1 gap-2">
              {stage.variables.map((key, index) => (
                <label key={index} className="flex min-w-0 items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] dark:bg-white/10">{`{{${index + 1}}}`}</span>
                  <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
                  <select aria-label={`Variável ${index + 1}`} className={`${inputClass} cursor-pointer`} value={key} onChange={(event) => onChange({ variables: stage.variables.map((item, position) => (position === index ? event.target.value as TemplateVariable : item)) })}>
                    {TEMPLATE_VARIABLES.map((variable) => <option key={variable.key} value={variable.key}>{variable.label}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <div className="min-w-0 rounded-xl bg-[#e7f6d9] p-3 text-xs leading-relaxed text-slate-800 dark:bg-white/5 dark:text-slate-200"><p className="whitespace-pre-wrap break-words">{preview}</p></div>
          </>
        )}
      </fieldset>
      <div className="mt-auto flex flex-wrap justify-end gap-2 pt-1">
        {campaignHref && <Link href={campaignHref} className={ghostButton}><Send className="h-3.5 w-3.5" />Abrir campanha</Link>}
        {canEdit && <button type="button" className={primaryButton} disabled={saving} onClick={onSave}>{saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}Salvar chamada</button>}
      </div>
    </section>
  );
}

function TimelineStage({ stage, effectiveDay, indicators, loadingIndicators, campaignHref }: {
  stage: Stage; effectiveDay: number; indicators: Indicators | null; loadingIndicators: boolean; campaignHref: string | null;
}) {
  return (
    <section className={`${cardClass} flex h-full min-w-0 flex-col gap-3`}>
      <header>
        <h3 className="text-base font-bold text-slate-900 dark:text-white">{stage.name}</h3>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">{triggerLabel(stage.daysOverdue)}{stage.callNumber === 2 && effectiveDay !== stage.daysOverdue ? ` · efetivo no dia ${effectiveDay}` : ""}</p>
      </header>
      <div className="grid min-w-0 grid-cols-2 gap-2">
        <Indicator icon={CheckCircle2} label="Aptos hoje" value={indicators?.eligible} tone="good" loading={loadingIndicators} />
        <Indicator icon={Send} label="Já disparados" value={indicators?.dispatched} loading={loadingIndicators} />
        <Indicator icon={PhoneOff} label="Nº inválido" value={indicators?.invalidPhone} tone="warn" loading={loadingIndicators} />
        <Indicator icon={Copy} label="Já receberam" value={indicators?.duplicate} tone="warn" loading={loadingIndicators} />
      </div>
      {campaignHref && <Link href={campaignHref} className={`${ghostButton} mt-auto self-end`}><Send className="h-3.5 w-3.5" />Abrir campanha</Link>}
    </section>
  );
}

function Indicator({ icon: Icon, label, value, tone, loading }: { icon: typeof Users; label: string; value: number | undefined; tone?: "good" | "warn"; loading: boolean }) {
  const color = tone === "good" ? "text-emerald-700 dark:text-emerald-300" : tone === "warn" && value ? "text-[#b4521f] dark:text-[#F7915E]" : "text-slate-900 dark:text-white";
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-lg bg-slate-50 p-2 dark:bg-white/5">
      <Icon className={`h-3.5 w-3.5 shrink-0 ${color}`} />
      <div className="min-w-0">
        <p className={`text-sm font-bold tabular-nums ${color}`}>{value === undefined ? (loading ? "…" : "-") : int(value)}</p>
        <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">{label}</p>
      </div>
    </div>
  );
}
