"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight, CalendarClock, Check, CheckCircle2, ChevronDown, ChevronRight, Copy, Flag, Info, Loader2, MessageCircle, PhoneOff, Phone, Plus, RefreshCw, RotateCcw, Save, Search, Send,
  ArrowDown, ArrowUp, Settings2, Trash2, TriangleAlert, Users, Zap, ZapOff,
} from "lucide-react";
import { useToast } from "@/components/ToastProvider";
import { usePermissions } from "@/hooks/usePermissions";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { MAX_CALLS, TEMPLATE_VARIABLES, fillTemplate, type PlanSummary, type TemplateVariable } from "@/lib/billing/rules";
import {
  MAX_PIPELINE_STAGES, TRIGGER_KINDS, buildTimeline, pipelineTriggerText, sanitizePipelineStages, timelineWarnings, triggerLabel, triggerShortcuts,
  type ConfiguredColumn, type PipelineStageConfig, type PipelineTrigger, type PipelineTriggerKind,
} from "@/lib/billing/pipeline";
import { EntityDialog } from "@/components/EntityDialog";
import {
  BillingFiltersForm, FilterToggle, PageHeader, brDate, cardClass, defaultFilters, filtersBody, ghostButton, inputClass, labelClass, money, primaryButton, readJson, titleName,
  type FilterState,
} from "@/components/financeiro/shared";

type Stage = { callNumber: number; name: string; templateName: string | null; templateLanguage: string; daysOverdue: number; minIntervalDays: number; variables: TemplateVariable[]; isActive: boolean };
type Template = { name: string; language: string; category: string; body: string; params: number };
type Indicators = PlanSummary & { dispatched: number };
type Column = ConfiguredColumn;
type PipelineData = { stages: Stage[]; indicators: Record<string, Indicators>; columns: Column[]; unassigned: number; criticalDays: number; stores: { code: string; name: string }[] };
type ReguaTab = "regua" | "chamadas" | "timeline";
type Timeline = ReturnType<typeof buildTimeline<Stage>>;

const REGUA_TABS: { id: ReguaTab; label: string; description: string }[] = [
  { id: "regua", label: "Régua", description: "Etapas, gatilhos e regras" },
  { id: "chamadas", label: "Chamadas", description: "Modelos e mensagens das etapas" },
  { id: "timeline", label: "Timeline", description: "Andamento operacional e pipeline" },
];

/** Etapas padrão (sempre existem); as extras podem ser removidas a partir da última. */
const FIXED_STAGES = 2;

const SAMPLE: Record<TemplateVariable, string> = {
  nome: "Maria", nome_completo: "Maria Souza", loja: "Óticas Brasil Centro", valor: "R$ 334,00", vencimento: "29/11/2026", dias_atraso: "12", referencia: "936/6", parcelas: "1",
};
const int = (value: number) => value.toLocaleString("pt-BR");
const dayLabel = (day: number) => (day === 0 ? "D0" : day > 0 ? `D+${day}` : `D${day}`);
const sameStage = (left: Stage, right: Stage) =>
  left.callNumber === right.callNumber && left.name === right.name && left.daysOverdue === right.daysOverdue &&
  left.minIntervalDays === right.minIntervalDays && left.templateName === right.templateName &&
  left.templateLanguage === right.templateLanguage && left.isActive === right.isActive &&
  left.variables.length === right.variables.length && left.variables.every((value, index) => value === right.variables[index]);
const effectiveDayOf = (timeline: Timeline, callNumber: number, fallback: number) =>
  timeline.find((mark) => mark.kind === "call" && mark.stage.callNumber === callNumber)?.day ?? fallback;
const conditionText = (stage: Stage) =>
  stage.callNumber === 1 ? "Título em aberto · WhatsApp válido · ainda sem esta chamada" : `Título em aberto · WhatsApp válido · ${stage.callNumber - 1}ª entregue e intervalo cumprido`;

export default function ReguaPage() {
  const toast = useToast();
  const { can } = usePermissions();
  const canEdit = can("financeiro.regua");
  const canSend = can("financeiro.disparar");
  const [stages, setStages] = useState<Stage[] | null>(null);
  const [savedStages, setSavedStages] = useState<Stage[] | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templatesError, setTemplatesError] = useState("");
  const [templatesLoaded, setTemplatesLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [filters, setFilters] = useState<FilterState>(defaultFilters);
  const [applied, setApplied] = useState<FilterState>(defaultFilters);
  const [showFilters, setShowFilters] = useState(false);
  const [pipeline, setPipeline] = useState<PipelineData | null>(null);
  const [pipelineLoading, setPipelineLoading] = useState(false);
  const [pipelineError, setPipelineError] = useState("");
  const [activeTab, setActiveTab] = useState<ReguaTab>("regua");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [selectedCall, setSelectedCall] = useState(1);
  const [editingPipeline, setEditingPipeline] = useState(false);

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
      setSavedStages(data.stages);
    } catch (error) {
      toast.error("Régua de cobrança", error instanceof Error ? error.message : undefined);
    }
    try {
      const data = await readJson<{ templates: Template[] }>(await fetch("/api/financeiro/templates", { cache: "no-store" }));
      setTemplates(data.templates);
    } catch (error) {
      setTemplatesError(error instanceof Error ? error.message : "Modelos indisponíveis.");
    } finally {
      setTemplatesLoaded(true);
    }
  }, [toast]);

  useEffect(() => { void load(); void loadPipeline(defaultFilters()); }, [load, loadPipeline]);

  const update = (callNumber: number, patch: Partial<Stage>) => setStages((list) => list?.map((stage) => (stage.callNumber === callNumber ? { ...stage, ...patch } : stage)) ?? null);

  const changedStages = useMemo(() => (stages && savedStages ? stages.filter((stage) => {
    const saved = savedStages.find((item) => item.callNumber === stage.callNumber);
    return !saved || !sameStage(stage, saved);
  }) : []), [stages, savedStages]);
  const hasUnsavedChanges = changedStages.length > 0;

  async function saveAll() {
    if (!savedStages || !hasUnsavedChanges) return;
    // Em ordem: a 4ª etapa só pode ser criada depois da 3ª existir no servidor.
    const changed = [...changedStages].sort((a, b) => a.callNumber - b.callNumber);
    setSaving(true);
    let updated = savedStages;
    try {
      for (const stage of changed) {
        const data = await readJson<{ stages: Stage[] }>(await fetch("/api/financeiro/regua", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(stage) }));
        const saved = data.stages.find((item) => item.callNumber === stage.callNumber);
        if (!saved) throw new Error(`A etapa ${stage.name} não retornou após salvar.`);
        updated = updated.some((item) => item.callNumber === saved.callNumber) ? updated.map((item) => item.callNumber === saved.callNumber ? saved : item) : [...updated, saved];
        setSavedStages(updated);
        setStages((current) => current?.map((item) => item.callNumber === saved.callNumber ? saved : item) ?? null);
      }
      toast.success(changed.length === 1 ? `${changed[0].name} salva` : "Alterações da régua salvas");
      void loadPipeline(applied);
    } catch (error) {
      toast.error("Não foi possível salvar todas as alterações", error instanceof Error ? error.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  function discard() {
    setStages(savedStages);
    setExpanded(null);
    if (savedStages && !savedStages.some((stage) => stage.callNumber === selectedCall)) setSelectedCall(1);
  }

  function addStage() {
    if (!stages || stages.length >= MAX_CALLS) return;
    const last = stages[stages.length - 1];
    const callNumber = last.callNumber + 1;
    const next: Stage = {
      callNumber, name: `${callNumber}ª Chamada`, templateName: null, templateLanguage: "pt_BR",
      daysOverdue: Math.max(1, last.daysOverdue + 15), minIntervalDays: 7, variables: [...last.variables], isActive: false,
    };
    setStages([...stages, next]);
    setExpanded(callNumber);
  }

  async function removeStage(stage: Stage) {
    if (!stages) return;
    const persisted = savedStages?.some((item) => item.callNumber === stage.callNumber);
    if (!persisted) {
      setStages(stages.filter((item) => item.callNumber !== stage.callNumber));
      setExpanded(null);
      return;
    }
    if (!window.confirm(`Remover a etapa "${stage.name}" da régua? O histórico de envios é mantido.`)) return;
    setSaving(true);
    try {
      const data = await readJson<{ stages: Stage[] }>(await fetch(`/api/financeiro/regua?callNumber=${stage.callNumber}`, { method: "DELETE" }));
      setSavedStages(data.stages);
      setStages((current) => current?.filter((item) => item.callNumber !== stage.callNumber) ?? null);
      setExpanded(null);
      if (selectedCall === stage.callNumber) setSelectedCall(1);
      toast.success(`${stage.name} removida`);
      void loadPipeline(applied);
    } catch (error) {
      toast.error("Não foi possível remover a etapa", error instanceof Error ? error.message : undefined);
    } finally {
      setSaving(false);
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
  const editable = canEdit && !saving;
  const selected = stages?.find((stage) => stage.callNumber === selectedCall) ?? stages?.[0] ?? null;

  return (
    <main className="min-w-0 space-y-6 px-0 pb-6 pt-1 sm:p-8">
      <PageHeader title="Régua de Cobrança" description="Configure as etapas e regras, prepare mensagens aprovadas e acompanhe cada título no pipeline.">
        {canEdit && stages && (
          <span role="status" className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold ${hasUnsavedChanges ? "bg-[#F7915E]/15 text-[#9a3d12] dark:text-[#F7915E]" : "bg-[#C4D600]/20 text-[#051647] dark:text-[#C4D600]"}`}>
            {hasUnsavedChanges ? <TriangleAlert className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
            {hasUnsavedChanges ? `${changedStages.length} alteração(ões) não salva(s)` : "Tudo salvo"}
          </span>
        )}
        {canEdit && hasUnsavedChanges && (
          <>
            <button type="button" className={ghostButton} disabled={saving} onClick={discard}><RotateCcw className="h-3.5 w-3.5" />Descartar</button>
            <button type="button" className={primaryButton} disabled={saving} onClick={() => void saveAll()}>
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}Salvar alterações
            </button>
          </>
        )}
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

      {activeTab !== "timeline" && warnings.map((warning) => (
        <p key={warning} role="status" className="flex items-start gap-2 rounded-lg border border-[#F7915E]/40 bg-[#F7915E]/10 px-3 py-2 text-xs text-[#9a3d12] dark:text-[#F7915E]"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />{warning}</p>
      ))}

      {activeTab === "regua" && (
        <section role="tabpanel" id="regua-panel-regua" aria-labelledby="regua-tab-regua" className="min-w-0 space-y-4">
          {!stages ? (
            <div className="flex justify-center py-16"><LoadingSpinner label="Carregando régua" /></div>
          ) : (
            <>
              <RulerTrack
                timeline={timeline}
                selected={expanded}
                canAdd={canEdit && !saving && stages.length < MAX_CALLS}
                onSelect={(callNumber) => setExpanded((current) => (current === callNumber ? null : callNumber))}
                onAdd={addStage}
              />
              <RuleTable
                stages={stages}
                timeline={timeline}
                savedStages={savedStages ?? []}
                expanded={expanded}
                canEdit={editable}
                canAdd={canEdit && !saving && stages.length < MAX_CALLS}
                onToggleExpand={(callNumber) => setExpanded((current) => (current === callNumber ? null : callNumber))}
                onChange={update}
                onAdd={addStage}
                onRemove={(stage) => void removeStage(stage)}
                onOpenCall={(callNumber) => { setSelectedCall(callNumber); setActiveTab("chamadas"); }}
              />
            </>
          )}
        </section>
      )}

      {activeTab === "chamadas" && (
        <section role="tabpanel" id="regua-panel-chamadas" aria-labelledby="regua-tab-chamadas" className="min-w-0">
          {!stages || !selected ? (
            <div className="flex justify-center py-16"><LoadingSpinner label="Carregando chamadas" /></div>
          ) : (
            <div className="grid min-w-0 gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
              <CallPicker stages={stages} timeline={timeline} templates={templates} selected={selected.callNumber} onSelect={setSelectedCall} />
              <CallEditor
                key={selected.callNumber}
                stage={selected}
                effectiveDay={effectiveDayOf(timeline, selected.callNumber, selected.daysOverdue)}
                templates={templates}
                templatesError={templatesError}
                templatesLoaded={templatesLoaded}
                canEdit={editable}
                campaignHref={canSend ? `/financeiro/campanhas?nova=1&call=${selected.callNumber}&${scope}` : null}
                onChange={(patch) => update(selected.callNumber, patch)}
              />
            </div>
          )}
        </section>
      )}

      {activeTab === "timeline" && (
        <section role="tabpanel" id="regua-panel-timeline" aria-labelledby="regua-tab-timeline" className="min-w-0 space-y-6">
          <section aria-label="Linha do tempo da régua" className="min-w-0 space-y-3">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-bold text-[#051647] dark:text-white"><CalendarClock className="h-4 w-4 text-[#002187] dark:text-[#C4D600]" />Linha do tempo</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Cada título recebe cada chamada uma única vez; números inválidos nunca entram na fila.</p>
            </div>
            {warnings.map((warning) => (
              <p key={warning} role="status" className="flex items-start gap-2 rounded-lg border border-[#F7915E]/40 bg-[#F7915E]/10 px-3 py-2 text-xs text-[#9a3d12] dark:text-[#F7915E]"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />{warning}</p>
            ))}
            {!stages ? (
              <div className="flex justify-center py-16"><LoadingSpinner label="Carregando régua" /></div>
            ) : (
              <ol className="grid min-w-0 auto-cols-[minmax(232px,1fr)] grid-flow-col gap-3 overflow-x-auto overscroll-x-contain pb-2 [scrollbar-width:thin]">
                {timeline.map((mark, index) => (
                  <li key={mark.kind === "due" ? "due" : `call-${mark.stage.callNumber}`} className="flex min-w-0 flex-col">
                    <div className="mb-2 flex items-center gap-2" aria-hidden>
                      <span className={`h-3 w-3 shrink-0 rounded-full ring-4 ring-white dark:ring-[#051647] ${mark.kind === "due" ? "bg-[#F7915E]" : mark.stage.isActive ? "bg-[#C4D600]" : "bg-slate-300 dark:bg-slate-600"}`} />
                      <span className="text-[10px] font-bold tabular-nums text-[#002187] dark:text-[#C4D600]">{dayLabel(mark.day)}</span>
                      {index < timeline.length - 1 && <span className="h-px flex-1 border-t-2 border-dashed border-slate-200 dark:border-white/10" />}
                    </div>
                    {mark.kind === "due" ? (
                      <DueCard />
                    ) : (
                      <TimelineStage stage={mark.stage} effectiveDay={mark.day} indicators={pipeline?.indicators[String(mark.stage.callNumber)] ?? null} loadingIndicators={pipelineLoading} campaignHref={canSend ? `/financeiro/campanhas?nova=1&call=${mark.stage.callNumber}&${scope}` : null} />
                    )}
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section aria-label="Pipeline de cobrança" className="min-w-0 space-y-3">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-bold text-[#051647] dark:text-white"><Users className="h-4 w-4 text-[#002187] dark:text-[#C4D600]" />Pipeline de cobrança</h2>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {pipeline && (
                  <p className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    {int(pipeline.columns.filter((column) => column.trigger.kind !== "regularized").reduce((sum, column) => sum + column.customers, 0))} clientes em aberto ·{" "}
                    {money(pipeline.columns.filter((column) => column.trigger.kind !== "regularized").reduce((sum, column) => sum + column.amount, 0))}
                  </p>
                )}
                {canEdit && pipeline && <button type="button" className={ghostButton} onClick={() => setEditingPipeline(true)}><Settings2 className="h-3.5 w-3.5" />Editar etapas</button>}
              </div>
            </div>
            {pipelineError && <p role="alert" className="flex items-start gap-2 rounded-lg bg-red-50 p-2.5 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-300"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />{pipelineError}</p>}
            {!pipeline ? (
              pipelineLoading && <div className="flex justify-center py-16"><LoadingSpinner label="Consultando títulos no VMSet" /></div>
            ) : (
              <div className={`flex min-w-0 flex-nowrap items-stretch gap-3 overflow-x-auto overscroll-x-contain pb-2 transition-opacity snap-x snap-mandatory sm:snap-none [scrollbar-width:thin] ${pipelineLoading ? "opacity-60" : ""}`}>
                {pipeline.columns.map((column, index) => (
                  <PipelineColumn key={column.id} step={index + 1} column={column} scope={scope} canSend={canSend} />
                ))}
              </div>
            )}
            {pipeline && pipeline.unassigned > 0 && (
              <p role="status" className="flex items-start gap-2 rounded-lg border border-[#F7915E]/40 bg-[#F7915E]/10 px-3 py-2 text-xs text-[#9a3d12] dark:text-[#F7915E]">
                <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />{int(pipeline.unassigned)} cliente(s) em aberto não se encaixam em nenhuma etapa com entrada automática. Ajuste os gatilhos em &quot;Editar etapas&quot;.
              </p>
            )}
          </section>
          {editingPipeline && pipeline && (
            <PipelineEditor
              initial={pipeline.columns}
              stagesOfRegua={stages ?? []}
              onClose={() => setEditingPipeline(false)}
              onSaved={() => { setEditingPipeline(false); void loadPipeline(applied); }}
            />
          )}

          <div className={`${cardClass} flex min-w-0 items-start gap-3 text-xs text-slate-600 dark:text-slate-300`}>
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#002187] dark:text-[#C4D600]" />
            <p className="min-w-0 break-words">
              Cada chamada depois da 1ª só sai para títulos que já receberam a anterior e depois do intervalo mínimo. &quot;Regularizado&quot; mostra quem foi cobrado e cujos títulos
              saíram do aberto no VMSet (pagos ou baixados). Os envios são feitos em <strong>Campanhas de Cobrança</strong>.
            </p>
          </div>
        </section>
      )}
    </main>
  );
}

/* ------------------------------------------------------------------ */
/* Aba Régua                                                           */
/* ------------------------------------------------------------------ */

function RulerTrack({ timeline, selected, canAdd, onSelect, onAdd }: {
  timeline: Timeline; selected: number | null; canAdd: boolean; onSelect: (callNumber: number) => void; onAdd: () => void;
}) {
  return (
    <section aria-label="Régua de cobrança" className={`${cardClass} min-w-0 space-y-3`}>
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-[#051647] dark:text-white">Régua de cobrança</h2>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Sequência de dias em relação ao vencimento. Toque em uma etapa para editar.</p>
        </div>
        {canAdd && <button type="button" className={ghostButton} onClick={onAdd}><Plus className="h-3.5 w-3.5" />Nova etapa</button>}
      </div>
      <ol className="flex min-w-0 flex-nowrap items-stretch overflow-x-auto overscroll-x-contain pb-1 [scrollbar-width:thin]">
        {timeline.map((mark, index) => {
          const isCall = mark.kind === "call";
          const active = isCall && selected === mark.stage.callNumber;
          const content = (
            <>
              <span className={`text-[11px] font-bold tabular-nums ${mark.kind === "due" ? "text-[#b4521f] dark:text-[#F7915E]" : "text-[#002187] dark:text-[#C4D600]"}`}>{dayLabel(mark.day)}</span>
              <span className="mt-0.5 block truncate text-xs font-bold text-[#051647] dark:text-white">{isCall ? mark.stage.name : "Vencimento"}</span>
              <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                <span className={`h-1.5 w-1.5 rounded-full ${!isCall ? "bg-[#F7915E]" : mark.stage.isActive ? "bg-[#C4D600]" : "bg-slate-300 dark:bg-slate-600"}`} />
                {!isCall ? "Marco inicial" : mark.stage.isActive ? "Ativa" : "Inativa"}
              </span>
            </>
          );
          return (
            <li key={isCall ? `rule-${mark.stage.callNumber}` : "due"} className="flex min-w-[148px] flex-1 items-center">
              {index > 0 && <ChevronRight aria-hidden className="mx-0.5 h-4 w-4 shrink-0 text-slate-300 dark:text-slate-600" />}
              {isCall ? (
                <button type="button" aria-pressed={active} onClick={() => onSelect(mark.stage.callNumber)} className={`h-full min-w-0 flex-1 cursor-pointer rounded-xl border px-3 py-2.5 text-left transition-colors ${active ? "border-[#002187] bg-[#002187]/5 ring-1 ring-[#002187]/30 dark:border-[#C4D600] dark:bg-[#C4D600]/10" : "border-slate-200 bg-slate-50 hover:border-slate-300 dark:border-slate-700 dark:bg-white/[0.03]"}`}>
                  {content}
                </button>
              ) : (
                <div className="h-full min-w-0 flex-1 rounded-xl border border-[#F7915E]/40 bg-[#F7915E]/5 px-3 py-2.5">{content}</div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const RULE_COLUMNS = "md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.1fr)_minmax(0,.9fr)_minmax(0,1.6fr)_96px_32px]";

function RuleTable({ stages, timeline, savedStages, expanded, canEdit, canAdd, onToggleExpand, onChange, onAdd, onRemove, onOpenCall }: {
  stages: Stage[]; timeline: Timeline; savedStages: Stage[]; expanded: number | null; canEdit: boolean; canAdd: boolean;
  onToggleExpand: (callNumber: number) => void; onChange: (callNumber: number, patch: Partial<Stage>) => void;
  onAdd: () => void; onRemove: (stage: Stage) => void; onOpenCall: (callNumber: number) => void;
}) {
  const lastCall = stages[stages.length - 1]?.callNumber;
  return (
    <section aria-label="Regras por etapa" className={`${cardClass} min-w-0 p-0`}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-4 pb-3 pt-4">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-[#051647] dark:text-white">Regras por etapa</h2>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Gatilho, intervalo e condição de envio de cada etapa. A loja é escolhida em cada campanha.</p>
        </div>
      </div>
      <div role="table" aria-label="Regras da régua" className="min-w-0">
        <div role="row" className={`hidden gap-3 border-y border-slate-200 bg-slate-50 px-4 py-2 text-[10px] font-bold uppercase tracking-wide text-slate-500 md:grid dark:border-slate-800 dark:bg-white/[0.03] dark:text-slate-400 ${RULE_COLUMNS}`}>
          <span role="columnheader">Etapa</span><span role="columnheader">Gatilho</span><span role="columnheader">Intervalo mínimo</span><span role="columnheader">Condição de envio</span><span role="columnheader">Status</span><span role="columnheader" className="sr-only">Editar</span>
        </div>
        <div className="divide-y divide-slate-100 border-t border-slate-200 md:border-t-0 dark:divide-slate-800 dark:border-slate-800">
          {stages.map((stage) => {
            const open = expanded === stage.callNumber;
            const effectiveDay = effectiveDayOf(timeline, stage.callNumber, stage.daysOverdue);
            const isNew = !savedStages.some((item) => item.callNumber === stage.callNumber);
            const canActivate = stage.isActive || !!stage.templateName;
            return (
              <div key={stage.callNumber} role="rowgroup" className={open ? "bg-slate-50/60 dark:bg-white/[0.02]" : ""}>
                <div role="row" className={`grid min-w-0 grid-cols-[minmax(0,1fr)_auto_32px] items-center gap-3 px-4 py-3 ${RULE_COLUMNS}`}>
                  <div role="cell" className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#051647] text-xs font-bold text-[#C4D600]">{stage.callNumber}ª</span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{stage.name || `${stage.callNumber}ª Chamada`}</p>
                      <p className="truncate text-[11px] text-slate-500 md:hidden dark:text-slate-400">{dayLabel(effectiveDay)} · {triggerLabel(stage.daysOverdue)}</p>
                      {isNew && <p className="text-[10px] font-semibold text-[#b4521f] dark:text-[#F7915E]">Nova · salve para criar</p>}
                    </div>
                  </div>
                  <div role="cell" className="hidden min-w-0 md:block">
                    <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">{triggerLabel(stage.daysOverdue)}</p>
                    <p className="text-[10px] tabular-nums text-slate-500 dark:text-slate-400">{dayLabel(stage.daysOverdue)}{effectiveDay !== stage.daysOverdue ? ` · efetivo ${dayLabel(effectiveDay)}` : ""}</p>
                  </div>
                  <div role="cell" className="hidden min-w-0 truncate text-xs text-slate-700 md:block dark:text-slate-200">
                    {stage.callNumber === 1 ? <span className="text-slate-400">Não se aplica</span> : `${stage.minIntervalDays} dia(s) após a ${stage.callNumber - 1}ª`}
                  </div>
                  <div role="cell" className="hidden min-w-0 text-[11px] leading-snug text-slate-600 md:block dark:text-slate-300">
                    <p className="line-clamp-2">{conditionText(stage)}</p>
                    {!stage.templateName && <button type="button" onClick={() => onOpenCall(stage.callNumber)} className="mt-0.5 cursor-pointer text-[10px] font-semibold text-[#b4521f] hover:underline dark:text-[#F7915E]">Sem modelo · configurar</button>}
                  </div>
                  <div role="cell" className="flex min-w-0 items-center">
                    <StatusSwitch
                      checked={stage.isActive}
                      disabled={!canEdit || !canActivate}
                      title={!canActivate ? "Escolha o modelo na aba Chamadas antes de ativar" : undefined}
                      label={`Status da ${stage.name}`}
                      onChange={(isActive) => onChange(stage.callNumber, { isActive })}
                    />
                  </div>
                  <button type="button" aria-expanded={open} aria-label={`${open ? "Fechar" : "Editar"} ${stage.name}`} onClick={() => onToggleExpand(stage.callNumber)} className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10">
                    <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
                  </button>
                </div>
                {open && (
                  <fieldset disabled={!canEdit} className="grid min-w-0 gap-3 px-4 pb-4 sm:grid-cols-2 lg:grid-cols-4">
                    <label className={labelClass}>Nome da etapa
                      <input value={stage.name} maxLength={60} onChange={(event) => onChange(stage.callNumber, { name: event.target.value })} className={`${inputClass} mt-1 font-semibold normal-case tracking-normal`} />
                    </label>
                    <div className="min-w-0">
                      <span className={labelClass}>Gatilho</span>
                      <div className="mt-1 flex min-w-0 gap-2">
                        <input
                          inputMode="numeric"
                          aria-label={`Dias do gatilho da ${stage.name}`}
                          className={`${inputClass} w-16 shrink-0 text-center tabular-nums`}
                          value={String(Math.abs(stage.daysOverdue))}
                          onChange={(event) => {
                            const days = Number(event.target.value.replace(/\D/g, "") || 0);
                            onChange(stage.callNumber, { daysOverdue: stage.daysOverdue < 0 ? -Math.min(30, days) : Math.min(365, days) });
                          }}
                        />
                        <select
                          aria-label={`Antes ou após o vencimento na ${stage.name}`}
                          className={`${inputClass} cursor-pointer`}
                          value={stage.daysOverdue < 0 ? "before" : "after"}
                          onChange={(event) => onChange(stage.callNumber, { daysOverdue: event.target.value === "before" ? -Math.min(30, Math.abs(stage.daysOverdue) || 1) : Math.abs(stage.daysOverdue) })}
                        >
                          <option value="after">após o vencimento</option>
                          {stage.callNumber === 1 && <option value="before">antes do vencimento</option>}
                        </select>
                      </div>
                    </div>
                    <label className={labelClass}>Intervalo mínimo
                      {stage.callNumber === 1 ? (
                        <span className="mt-1 flex h-9 items-center rounded-lg bg-slate-100 px-2.5 text-xs font-medium normal-case tracking-normal text-slate-500 dark:bg-white/5 dark:text-slate-400">Não se aplica à 1ª etapa</span>
                      ) : (
                        <span className="relative mt-1 block">
                          <input inputMode="numeric" className={`${inputClass} pr-24 tabular-nums`} value={String(stage.minIntervalDays)} onChange={(event) => onChange(stage.callNumber, { minIntervalDays: Math.min(180, Number(event.target.value.replace(/\D/g, "") || 0)) })} />
                          <span className="pointer-events-none absolute right-2.5 top-2.5 text-[10px] normal-case tracking-normal text-slate-500">dias após a {stage.callNumber - 1}ª</span>
                        </span>
                      )}
                    </label>
                    <div className="min-w-0">
                      <span className={labelClass}>Condição de envio</span>
                      <p className="mt-1 rounded-lg bg-slate-100 px-2.5 py-2 text-[11px] leading-snug text-slate-600 dark:bg-white/5 dark:text-slate-300">{conditionText(stage)}</p>
                    </div>
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 sm:col-span-2 lg:col-span-4">
                      <button type="button" className={ghostButton} onClick={() => onOpenCall(stage.callNumber)}><MessageCircle className="h-3.5 w-3.5" />{stage.templateName ? "Mensagem da etapa" : "Configurar mensagem"}</button>
                      {stage.callNumber > FIXED_STAGES && stage.callNumber === lastCall && (
                        <button type="button" onClick={() => onRemove(stage)} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:text-red-300 dark:hover:bg-red-500/10">
                          <Trash2 className="h-3.5 w-3.5" />Remover etapa
                        </button>
                      )}
                    </div>
                  </fieldset>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
        <p className="text-[11px] text-slate-500 dark:text-slate-400">{stages.length} de {MAX_CALLS} etapas · novas etapas exigem a anterior entregue.</p>
        {canAdd && <button type="button" className={primaryButton} onClick={onAdd}><Plus className="h-3.5 w-3.5" />Adicionar etapa</button>}
      </div>
    </section>
  );
}

function StatusSwitch({ checked, disabled, title, label, onChange }: { checked: boolean; disabled: boolean; title?: string; label: string; onChange: (value: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex cursor-pointer items-center gap-2 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${checked ? "bg-[#002187] dark:bg-[#C4D600]" : "bg-slate-300 dark:bg-slate-600"}`}>
        <span className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-[18px]" : "translate-x-0.5"}`} />
      </span>
      <span className={`w-11 text-left text-[11px] font-semibold ${checked ? "text-[#002187] dark:text-[#C4D600]" : "text-slate-500 dark:text-slate-400"}`}>{checked ? "Ativa" : "Inativa"}</span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Aba Chamadas                                                        */
/* ------------------------------------------------------------------ */

function CallPicker({ stages, timeline, templates, selected, onSelect }: {
  stages: Stage[]; timeline: Timeline; templates: Template[]; selected: number; onSelect: (callNumber: number) => void;
}) {
  return (
    <nav aria-label="Chamadas da régua" className="flex min-w-0 gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0 [scrollbar-width:thin]">
      {stages.map((stage) => {
        const active = stage.callNumber === selected;
        const approved = templates.some((item) => item.name === stage.templateName && item.language === stage.templateLanguage);
        return (
          <button
            key={stage.callNumber}
            type="button"
            aria-current={active}
            onClick={() => onSelect(stage.callNumber)}
            className={`flex min-w-[168px] cursor-pointer items-center gap-2.5 rounded-xl border p-2.5 text-left transition-colors lg:min-w-0 ${active ? "border-[#002187] bg-[#002187]/5 ring-1 ring-[#002187]/30 dark:border-[#C4D600] dark:bg-[#C4D600]/10" : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-[#07194f]"}`}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#051647] text-xs font-bold text-[#C4D600]">{stage.callNumber}ª</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-bold text-slate-900 dark:text-white">{stage.name}</span>
              <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">{dayLabel(effectiveDayOf(timeline, stage.callNumber, stage.daysOverdue))} · {approved ? "modelo aprovado" : stage.templateName ? "modelo indisponível" : "sem modelo"}</span>
            </span>
            <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${stage.isActive ? "bg-[#C4D600]" : "bg-slate-300 dark:bg-slate-600"}`} />
          </button>
        );
      })}
    </nav>
  );
}

function CallEditor({ stage, effectiveDay, templates, templatesError, templatesLoaded, canEdit, campaignHref, onChange }: {
  stage: Stage; effectiveDay: number; templates: Template[]; templatesError: string; templatesLoaded: boolean; canEdit: boolean; campaignHref: string | null;
  onChange: (patch: Partial<Stage>) => void;
}) {
  const template = templates.find((item) => item.name === stage.templateName && item.language === stage.templateLanguage) ?? null;
  const preview = useMemo(() => (template ? fillTemplate(template.body, stage.variables.map((key) => SAMPLE[key])) : ""), [template, stage.variables]);
  function pickTemplate(value: string) {
    const [name, language] = value.split("|");
    const next = templates.find((item) => item.name === name && item.language === language);
    if (!next) return onChange({ templateName: null, isActive: false });
    const variables = Array.from({ length: next.params }, (_, index) => stage.variables[index] ?? TEMPLATE_VARIABLES[index % TEMPLATE_VARIABLES.length].key);
    onChange({ templateName: next.name, templateLanguage: next.language, variables });
  }
  const status = template ? "approved" : stage.templateName && !templatesLoaded ? "checking" : stage.templateName ? "missing" : "none";
  return (
    <section className={`${cardClass} min-w-0 space-y-4`} aria-label={`Mensagem da ${stage.name}`}>
      <header className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-base font-bold text-slate-900 dark:text-white">{stage.name}</h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Mensagem Meta para envio fora da janela de 24 horas</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold ${status === "approved" ? "bg-[#C4D600]/20 text-[#051647] dark:text-[#C4D600]" : status === "missing" ? "bg-[#F7915E]/15 text-[#9a3d12] dark:text-[#F7915E]" : "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300"}`}>
            {status === "approved" ? <><Check className="h-3 w-3" />Aprovado</> : status === "checking" ? "Verificando" : status === "missing" ? "Indisponível" : "Sem modelo"}
          </span>
          {campaignHref && <Link href={campaignHref} className={ghostButton}><Send className="h-3.5 w-3.5" />Abrir campanha</Link>}
        </div>
      </header>

      <dl className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ["Gatilho", triggerLabel(stage.daysOverdue)],
          ["Dia efetivo", dayLabel(effectiveDay)],
          ["Intervalo", stage.callNumber === 1 ? "Não se aplica" : `${stage.minIntervalDays} dia(s) após a ${stage.callNumber - 1}ª`],
          ["Status", stage.isActive ? "Ativa" : "Inativa"],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-lg bg-slate-50 px-2.5 py-2 dark:bg-white/5">
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt>
            <dd className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid min-w-0 items-stretch gap-4 xl:grid-cols-2">
        <fieldset disabled={!canEdit} className="flex min-w-0 flex-col gap-3">
          <label className={labelClass}>Modelo aprovado pela Meta
            <select className={`${inputClass} mt-1 cursor-pointer normal-case tracking-normal`} value={stage.templateName ? `${stage.templateName}|${stage.templateLanguage}` : ""} onChange={(event) => pickTemplate(event.target.value)}>
              <option value="">Selecione um modelo aprovado</option>
              {stage.templateName && !template && <option value={`${stage.templateName}|${stage.templateLanguage}`}>{stage.templateName} · {stage.templateLanguage} (indisponível)</option>}
              {templates.map((item) => <option key={`${item.name}|${item.language}`} value={`${item.name}|${item.language}`}>{item.name} · {item.language}</option>)}
            </select>
            {template && <span className="mt-1 block text-[10px] font-medium normal-case tracking-normal text-slate-500 dark:text-slate-400">Aprovado · idioma {template.language} · {template.category} · {template.params} variável(is)</span>}
            {templatesError && <span className="mt-1 block normal-case tracking-normal text-red-600">{templatesError}</span>}
          </label>
          <div className="min-w-0 flex-1 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <h3 className={labelClass}>Mapeamento de variáveis</h3>
            {template && stage.variables.length ? (
              <div className="mt-2 grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                {stage.variables.map((key, index) => (
                  <label key={index} className="flex min-w-0 items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <span className="shrink-0 rounded bg-slate-100 px-1.5 py-1 font-mono text-[11px] dark:bg-white/10">{`{{${index + 1}}}`}</span>
                    <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
                    <select aria-label={`Variável ${index + 1}`} className={`${inputClass} cursor-pointer`} value={key} onChange={(event) => onChange({ variables: stage.variables.map((item, position) => (position === index ? event.target.value as TemplateVariable : item)) })}>
                      {TEMPLATE_VARIABLES.map((variable) => <option key={variable.key} value={variable.key}>{variable.label}</option>)}
                    </select>
                  </label>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">{template ? "Este modelo não usa variáveis." : "Escolha um modelo para mapear as variáveis {{1}}, {{2}}... aos dados do título."}</p>
            )}
          </div>
        </fieldset>

        <section aria-label={`Pré-visualização do WhatsApp para ${stage.name}`} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-[#051647]">
          <header className="flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-[#07194f]">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#C4D600]/25 text-[#051647] dark:text-[#C4D600]"><MessageCircle className="h-4 w-4" /></span>
            <div className="min-w-0"><p className="text-xs font-bold text-[#051647] dark:text-white">Prévia do WhatsApp</p><p className="text-[10px] text-slate-500 dark:text-slate-400">Mensagem como o cliente verá</p></div>
          </header>
          <div className="flex min-h-40 flex-1 items-end bg-[#f7f8f5] p-3 dark:bg-[#07194f]">
            {template ? (
              <div className="max-w-[95%] rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-3 py-2.5 shadow-sm dark:border-slate-700 dark:bg-[#0b245f]">
                <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-800 dark:text-slate-100">{preview}</p>
                <p className="mt-2 text-right text-[9px] text-slate-400">Prévia · variáveis de exemplo</p>
              </div>
            ) : (
              <div className="m-auto max-w-xs py-4 text-center">
                <MessageCircle className="mx-auto h-6 w-6 text-slate-300 dark:text-slate-500" />
                <p className="mt-2 text-xs font-semibold text-slate-500 dark:text-slate-300">Selecione um modelo aprovado para ver a mensagem.</p>
              </div>
            )}
          </div>
        </section>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Aba Timeline                                                        */
/* ------------------------------------------------------------------ */

const timelineCard = `${cardClass} flex h-full min-h-[212px] min-w-0 flex-col gap-3`;

function DueCard() {
  return (
    <section className={timelineCard}>
      <header className="min-w-0">
        <h3 className="flex items-center gap-1.5 truncate text-sm font-bold text-slate-900 dark:text-white"><Flag className="h-3.5 w-3.5 shrink-0 text-[#F7915E]" />Vencimento</h3>
        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">Dia 0 · marco inicial da cobrança</p>
      </header>
      <p className="flex-1 rounded-lg bg-slate-50 p-2.5 text-[11px] leading-relaxed text-slate-600 dark:bg-white/5 dark:text-slate-300">
        Títulos que vencem hoje entram na régua. Etapas com gatilho antes do vencimento funcionam como lembrete; as demais contam os dias de atraso a partir daqui.
      </p>
    </section>
  );
}

function TimelineStage({ stage, effectiveDay, indicators, loadingIndicators, campaignHref }: {
  stage: Stage; effectiveDay: number; indicators: Indicators | null; loadingIndicators: boolean; campaignHref: string | null;
}) {
  return (
    <section className={timelineCard}>
      <header className="flex min-w-0 items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">{stage.name}</h3>
          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">{triggerLabel(stage.daysOverdue)}{effectiveDay !== stage.daysOverdue ? ` · efetivo ${dayLabel(effectiveDay)}` : ""}</p>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${stage.isActive ? "bg-[#C4D600]/20 text-[#051647] dark:text-[#C4D600]" : "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-400"}`}>{stage.isActive ? "Ativa" : "Inativa"}</span>
      </header>
      <div className="grid min-w-0 flex-1 grid-cols-2 content-start gap-2">
        <Indicator icon={CheckCircle2} label="Aptos hoje" value={indicators?.eligible} tone="good" loading={loadingIndicators} />
        <Indicator icon={Send} label="Já disparados" value={indicators?.dispatched} loading={loadingIndicators} />
        <Indicator icon={PhoneOff} label="Nº inválido" value={indicators?.invalidPhone} tone="warn" loading={loadingIndicators} />
        <Indicator icon={Copy} label="Já receberam" value={indicators?.duplicate} tone="warn" loading={loadingIndicators} />
      </div>
      <div className="flex h-9 justify-end">
        {campaignHref && <Link href={campaignHref} className={ghostButton}><Send className="h-3.5 w-3.5" />Abrir campanha</Link>}
      </div>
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

/** Cor do topo da coluna pelo tipo de gatilho (etapas criadas pelo usuário seguem o mesmo código visual). */
function columnAccent(column: Column) {
  if (!column.auto) return "border-t-slate-300 dark:border-t-slate-600";
  const { trigger } = column;
  switch (trigger.kind) {
    case "due": return "border-t-sky-400";
    case "late": return trigger.minDays >= 30 ? "border-t-red-500" : "border-t-slate-400";
    case "eligible": return trigger.call === 1 ? "border-t-[#002187] dark:border-t-indigo-400" : "border-t-[#F7915E]";
    case "sent": return trigger.call === 1 ? "border-t-[#CFDB6D]" : "border-t-[#C4D600]";
    case "regularized": return "border-t-[#C4D600]";
  }
}

function PipelineColumn({ step, column, scope, canSend }: { step: number; column: Column; scope: string; canSend: boolean }) {
  const shortcut = triggerShortcuts(column);
  return (
    <div className={`flex w-[min(272px,82vw)] shrink-0 snap-start flex-col rounded-2xl border border-t-4 border-slate-200 bg-slate-50/70 dark:border-white/10 dark:bg-white/[0.03] ${columnAccent(column)}`}>
      <header className="flex min-h-[148px] flex-col gap-1 border-b border-slate-200/70 px-3 py-2.5 dark:border-white/5">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h3 className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-[#051647] dark:text-white">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white text-[10px] font-bold text-slate-500 ring-1 ring-slate-200 dark:bg-white/10 dark:text-slate-300 dark:ring-white/10">{step}</span>
            <span className="truncate">{column.title}</span>
          </h3>
          <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-xs font-bold tabular-nums text-slate-600 ring-1 ring-slate-200 dark:bg-white/10 dark:text-slate-200 dark:ring-white/10">{int(column.customers)}</span>
        </div>
        <p className="text-base font-bold tabular-nums text-slate-900 dark:text-white">{money(column.amount)}</p>
        <p className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">{int(column.titles)} título(s)</p>
        <p title={column.auto ? `Entrada automática: ${column.hint}` : "Entrada automática desativada"} className={`flex min-w-0 items-start gap-1 rounded-md px-1.5 py-1 text-[10px] font-semibold leading-snug ${column.auto ? "bg-[#002187]/[0.06] text-[#002187] dark:bg-[#C4D600]/10 dark:text-[#C4D600]" : "bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-slate-400"}`}>
          {column.auto ? <Zap className="mt-px h-3 w-3 shrink-0" /> : <ZapOff className="mt-px h-3 w-3 shrink-0" />}
          <span className="line-clamp-2 min-w-0">{column.auto ? column.hint : "Entrada automática desativada"}</span>
        </p>
        <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
          {shortcut.query && <Link href={`/financeiro/inadimplentes?${shortcut.query}&${scope}`} className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 dark:text-slate-200">Ver lista<ArrowRight className="h-3 w-3" /></Link>}
          {shortcut.call && canSend && <Link href={`/financeiro/campanhas?nova=1&call=${shortcut.call}&${shortcut.query}&${scope}`} className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-[#051647] px-2 text-[11px] font-semibold text-white hover:bg-[#002187] dark:bg-[#C4D600] dark:text-[#051647]"><Send className="h-3 w-3" />Campanha {shortcut.call}ª</Link>}
        </div>
      </header>
      <div className="max-h-[60vh] min-h-32 flex-1 space-y-2 overflow-y-auto overscroll-contain p-2">
        {column.cards.map((card) => (
          <article key={`${column.id}-${card.cpf}`} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 shadow-sm dark:border-white/10 dark:bg-[#07194f]">
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
              <p className="min-w-0 truncate text-sm font-semibold text-[#051647] dark:text-white">{titleName(card.name)}</p>
              <span className="text-right text-xs font-bold tabular-nums text-slate-900 dark:text-white">{money(card.amount)}</span>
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
        {!column.cards.length && <p className="px-2 py-6 text-center text-xs text-slate-400">{column.auto ? "Ninguém nesta etapa." : "Entrada automática desligada."}</p>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Editor das etapas do pipeline                                       */
/* ------------------------------------------------------------------ */

type DraftStage = PipelineStageConfig & { customers: number; amount: number };

const defaultTrigger = (kind: PipelineTriggerKind, firstCall: number): PipelineTrigger =>
  kind === "due" ? { kind, maxDaysLate: 0 } : kind === "late" ? { kind, minDays: 30 } : kind === "regularized" ? { kind } : { kind, call: firstCall };

function PipelineEditor({ initial, stagesOfRegua, onClose, onSaved }: {
  initial: Column[]; stagesOfRegua: Stage[]; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState<DraftStage[]>(() => initial.map((column) => ({ id: column.id, title: column.title, trigger: column.trigger, auto: column.auto, campaignCall: column.campaignCall, customers: column.customers, amount: column.amount })));
  const [position, setPosition] = useState(() => {
    const paid = initial.findIndex((column) => column.trigger.kind === "regularized");
    return paid >= 0 ? paid : initial.length;
  });
  const [confirming, setConfirming] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const calls = stagesOfRegua.length ? stagesOfRegua.map((stage) => stage.callNumber) : [1, 2];
  const callName = (call: number) => stagesOfRegua.find((stage) => stage.callNumber === call)?.name ?? `${call}ª Chamada`;
  const hasRegularized = draft.some((stage) => stage.trigger.kind === "regularized");

  const patch = (id: string, change: Partial<DraftStage>) => setDraft((list) => list.map((stage) => (stage.id === id ? { ...stage, ...change } : stage)));
  const move = (index: number, delta: number) => setDraft((list) => {
    const next = [...list];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    return next;
  });
  function add() {
    if (draft.length >= MAX_PIPELINE_STAGES) return;
    const stage: DraftStage = { id: `etapa-${Date.now().toString(36)}`, title: "Nova etapa", trigger: { kind: "late", minDays: 30 }, auto: true, campaignCall: null, customers: 0, amount: 0 };
    const at = Math.min(Math.max(0, position), draft.length);
    setDraft((list) => [...list.slice(0, at), stage, ...list.slice(at)]);
    setPosition(at + 1);
  }
  function remove(id: string) {
    setDraft((list) => list.filter((stage) => stage.id !== id));
    setConfirming(null);
    setPosition((current) => Math.min(current, draft.length - 1));
  }

  async function save(reset = false) {
    setError("");
    const body = reset ? null : draft.map(({ id, title, trigger, auto, campaignCall }) => ({ id, title, trigger, auto, campaignCall }));
    if (!reset) {
      const check = sanitizePipelineStages(body, MAX_CALLS);
      if (!check.ok) return setError(check.error);
    } else if (!window.confirm("Voltar às 8 etapas padrão do pipeline? Suas etapas personalizadas serão descartadas.")) return;
    setSaving(true);
    try {
      await readJson(await fetch("/api/financeiro/regua/pipeline", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stages: body }) }));
      toast.success(reset ? "Pipeline restaurado ao padrão" : "Etapas do pipeline salvas");
      onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar as etapas.");
    } finally {
      setSaving(false);
    }
  }

  const iconButton = "grid h-9 w-8 cursor-pointer place-items-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-white/10";
  return (
    <EntityDialog titleId="pipeline-editor-title" title="Etapas do pipeline de cobrança" description="Nome, ordem e gatilho de entrada automática de cada etapa" size="panel" onClose={onClose}>
      <div className="flex min-h-0 flex-1 flex-col">
        <p className="mb-3 flex shrink-0 items-start gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:bg-white/5 dark:text-slate-300">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#002187] dark:text-[#C4D600]" />
          O pipeline avança da esquerda para a direita: quando um cliente atende ao gatilho de mais de uma etapa, ele fica na mais à direita. Os gatilhos de chamada usam os dias e intervalos da Régua.
        </p>
        <ol className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-0.5">
          {draft.map((stage, index) => {
            const { trigger } = stage;
            return (
              <li key={stage.id} className={`min-w-0 rounded-xl border p-3 ${stage.auto ? "border-slate-200 dark:border-slate-700" : "border-dashed border-slate-300 bg-slate-50/60 dark:border-slate-600 dark:bg-white/[0.02]"}`}>
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#051647] text-[11px] font-bold text-[#C4D600]">{index + 1}</span>
                  <input aria-label={`Nome da etapa ${index + 1}`} value={stage.title} maxLength={40} onChange={(event) => patch(stage.id, { title: event.target.value })} className={`${inputClass} font-semibold`} />
                  <div className="flex shrink-0 items-center">
                    <button type="button" aria-label="Mover para a esquerda" title="Mover para a esquerda" disabled={index === 0} onClick={() => move(index, -1)} className={iconButton}><ArrowUp className="h-4 w-4" /></button>
                    <button type="button" aria-label="Mover para a direita" title="Mover para a direita" disabled={index === draft.length - 1} onClick={() => move(index, 1)} className={iconButton}><ArrowDown className="h-4 w-4" /></button>
                    <button type="button" aria-label={`Remover ${stage.title}`} title="Remover etapa" disabled={draft.length <= 1} onClick={() => (stage.customers > 0 ? setConfirming(stage.id) : remove(stage.id))} className={`${iconButton} text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10`}><Trash2 className="h-4 w-4" /></button>
                  </div>
                </div>

                {confirming === stage.id && (
                  <div role="alert" className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                    <span className="min-w-0">{int(stage.customers)} cliente(s) · {money(stage.amount)} estão nesta etapa e serão reclassificados pelos gatilhos das outras etapas.</span>
                    <span className="flex shrink-0 gap-1.5">
                      <button type="button" onClick={() => setConfirming(null)} className="h-8 cursor-pointer rounded-lg border border-red-200 bg-white px-2.5 font-semibold text-slate-600 dark:border-white/10 dark:bg-transparent dark:text-slate-300">Cancelar</button>
                      <button type="button" onClick={() => remove(stage.id)} className="h-8 cursor-pointer rounded-lg bg-red-600 px-2.5 font-semibold text-white hover:bg-red-700">Remover</button>
                    </span>
                  </div>
                )}

                <div className="mt-2 grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
                  <label className={labelClass}>Gatilho de entrada
                    <select value={trigger.kind} onChange={(event) => patch(stage.id, { trigger: defaultTrigger(event.target.value as PipelineTriggerKind, calls[0]) })} className={`${inputClass} mt-1 cursor-pointer normal-case tracking-normal`}>
                      {TRIGGER_KINDS.filter((item) => item.kind !== "regularized" || !hasRegularized || trigger.kind === "regularized").map((item) => <option key={item.kind} value={item.kind}>{item.label}</option>)}
                    </select>
                  </label>
                  <div className="min-w-0">
                    {trigger.kind === "due" && (
                      <label className={labelClass}>Até quantos dias de atraso
                        <input inputMode="numeric" value={String(trigger.maxDaysLate)} onChange={(event) => patch(stage.id, { trigger: { kind: "due", maxDaysLate: Math.min(365, Number(event.target.value.replace(/\D/g, "") || 0)) } })} className={`${inputClass} mt-1 tabular-nums`} />
                      </label>
                    )}
                    {trigger.kind === "late" && (
                      <label className={labelClass}>Atraso mínimo (dias)
                        <input inputMode="numeric" value={String(trigger.minDays)} onChange={(event) => patch(stage.id, { trigger: { kind: "late", minDays: Math.min(3650, Number(event.target.value.replace(/\D/g, "") || 0)) } })} className={`${inputClass} mt-1 tabular-nums`} />
                      </label>
                    )}
                    {(trigger.kind === "eligible" || trigger.kind === "sent") && (
                      <label className={labelClass}>Chamada da Régua
                        <select value={trigger.call} onChange={(event) => patch(stage.id, { trigger: { kind: trigger.kind, call: Number(event.target.value) } })} className={`${inputClass} mt-1 cursor-pointer normal-case tracking-normal`}>
                          {calls.map((call) => <option key={call} value={call}>{callName(call)}</option>)}
                        </select>
                      </label>
                    )}
                    {trigger.kind === "regularized" && <p className="pt-1 text-[11px] text-slate-500 sm:pt-6 dark:text-slate-400">Vem dos envios cujos títulos saíram do aberto.</p>}
                  </div>
                </div>

                <div className="mt-2 flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <input type="checkbox" checked={stage.auto} onChange={(event) => patch(stage.id, { auto: event.target.checked })} className="h-4 w-4 cursor-pointer accent-[#002187]" />
                    {stage.auto ? "Entrada automática ligada" : "Entrada automática desligada"}
                  </label>
                  {trigger.kind !== "regularized" && (
                    <label className="flex min-w-0 items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">Ação rápida
                      <select value={stage.campaignCall ?? ""} onChange={(event) => patch(stage.id, { campaignCall: event.target.value ? Number(event.target.value) : null })} className="h-8 min-w-0 cursor-pointer rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 outline-none dark:border-slate-700 dark:bg-[#051647] dark:text-slate-200">
                        <option value="">Sem campanha</option>
                        {calls.map((call) => <option key={call} value={call}>Campanha {call}ª</option>)}
                      </select>
                    </label>
                  )}
                </div>
                <p className="mt-1.5 truncate text-[10px] text-slate-400" title={pipelineTriggerText(trigger)}>{stage.auto ? `Entra quando: ${pipelineTriggerText(trigger)}` : "Etapa visível, sem entrada automática"}</p>
              </li>
            );
          })}
        </ol>

        <div className="mt-3 flex shrink-0 flex-wrap items-center gap-2 rounded-xl border border-dashed border-slate-300 p-2 dark:border-slate-600">
          <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-slate-600 dark:text-slate-300">Nova etapa
            <select value={position} onChange={(event) => setPosition(Number(event.target.value))} className="h-9 min-w-0 flex-1 cursor-pointer rounded-lg border border-slate-200 bg-white px-2 text-xs outline-none dark:border-slate-700 dark:bg-[#051647] dark:text-white">
              <option value={0}>No início</option>
              {draft.map((stage, index) => <option key={stage.id} value={index + 1}>Depois de {stage.title || `etapa ${index + 1}`}</option>)}
            </select>
          </label>
          <button type="button" className={ghostButton} disabled={draft.length >= MAX_PIPELINE_STAGES} onClick={add}><Plus className="h-3.5 w-3.5" />Adicionar</button>
        </div>

        {error && <p role="alert" className="mt-2 flex shrink-0 items-start gap-2 rounded-lg bg-red-50 p-2.5 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-300"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />{error}</p>}

        <footer className="mt-3 flex shrink-0 flex-col-reverse gap-2 border-t border-slate-200 pt-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-700">
          <button type="button" className={ghostButton} disabled={saving} onClick={() => void save(true)}><RotateCcw className="h-3.5 w-3.5" />Restaurar padrão</button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <button type="button" className={ghostButton} disabled={saving} onClick={onClose}>Cancelar</button>
            <button type="button" className={primaryButton} disabled={saving} onClick={() => void save()}>{saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}Salvar etapas</button>
          </div>
        </footer>
      </div>
    </EntityDialog>
  );
}
