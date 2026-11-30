"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, Loader2, Save, ArrowRight, Info } from "lucide-react";
import { useToast } from "@/components/ToastProvider";
import { usePermissions } from "@/hooks/usePermissions";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { TEMPLATE_VARIABLES, fillTemplate, type TemplateVariable } from "@/lib/billing/rules";
import { PageHeader, cardClass, inputClass, labelClass, primaryButton, readJson } from "@/components/financeiro/shared";

type Stage = { callNumber: 1 | 2; name: string; templateName: string | null; templateLanguage: string; daysOverdue: number; minIntervalDays: number; variables: TemplateVariable[]; isActive: boolean };
type Template = { name: string; language: string; category: string; body: string; params: number };

const SAMPLE: Record<TemplateVariable, string> = {
  nome: "Maria", nome_completo: "Maria Souza", loja: "Óticas Brasil Centro", valor: "R$ 334,00", vencimento: "29/11/2026", dias_atraso: "12", referencia: "936/6", parcelas: "1",
};

export default function ReguaPage() {
  const toast = useToast();
  const { can } = usePermissions();
  const canEdit = can("financeiro.regua");
  const [stages, setStages] = useState<Stage[] | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templatesError, setTemplatesError] = useState("");
  const [saving, setSaving] = useState<number | null>(null);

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

  useEffect(() => { void load(); }, [load]);

  const update = (callNumber: number, patch: Partial<Stage>) => setStages((list) => list?.map((stage) => (stage.callNumber === callNumber ? { ...stage, ...patch } : stage)) ?? null);

  async function save(stage: Stage) {
    setSaving(stage.callNumber);
    try {
      const data = await readJson<{ stages: Stage[] }>(await fetch("/api/financeiro/regua", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(stage) }));
      setStages(data.stages);
      toast.success(`${stage.name} salva`);
    } catch (error) {
      toast.error("Não foi possível salvar", error instanceof Error ? error.message : undefined);
    } finally {
      setSaving(null);
    }
  }

  return (
    <main className="min-w-0 space-y-6 px-0 pb-6 pt-1 sm:p-8">
      <PageHeader title="Régua de Cobrança" description="Duas chamadas por título em atraso, cada uma com um modelo aprovado na Meta (sai fora da janela de 24 h)." />

      <div className={`${cardClass} flex min-w-0 items-start gap-3 text-xs text-slate-600 dark:text-slate-300`}>
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#002187] dark:text-[#C4D600]" />
        <p className="min-w-0 break-words">
          A 2ª chamada só sai para títulos que já receberam a 1ª e depois do intervalo mínimo. Cada título recebe cada chamada uma única vez,
          e números inválidos nunca entram na fila. Os envios são feitos em <strong>Campanhas de Cobrança</strong>.
        </p>
      </div>

      {!stages ? (
        <div className="flex justify-center py-16"><LoadingSpinner label="Carregando régua" /></div>
      ) : (
        <div className="grid min-w-0 grid-cols-1 items-stretch gap-4 lg:grid-cols-2">
          {stages.map((stage) => (
            <StageCard key={stage.callNumber} stage={stage} templates={templates} templatesError={templatesError} canEdit={canEdit} saving={saving === stage.callNumber}
              onChange={(patch) => update(stage.callNumber, patch)} onSave={() => void save(stage)} />
          ))}
        </div>
      )}
    </main>
  );
}

function StageCard({ stage, templates, templatesError, canEdit, saving, onChange, onSave }: {
  stage: Stage; templates: Template[]; templatesError: string; canEdit: boolean; saving: boolean; onChange: (patch: Partial<Stage>) => void; onSave: () => void;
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
    <section className={`${cardClass} flex h-full flex-col gap-4`}>
      <header className="flex min-w-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#051647] text-sm font-bold text-[#C4D600]">{stage.callNumber}ª</span>
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold text-slate-900 dark:text-white">{stage.name}</h2>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">{stage.callNumber === 1 ? "Primeiro contato após o vencimento" : "Reforço após a 1ª chamada"}</p>
          </div>
        </div>
        <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <input type="checkbox" className="h-4 w-4 cursor-pointer accent-[#002187]" checked={stage.isActive} disabled={!canEdit} onChange={(event) => onChange({ isActive: event.target.checked })} />
          Ativa
        </label>
      </header>

      <fieldset disabled={!canEdit} className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
        <label className={`${labelClass} sm:col-span-2`}>Modelo aprovado (Meta)
          <select className={`${inputClass} mt-1 cursor-pointer`} value={stage.templateName ? `${stage.templateName}|${stage.templateLanguage}` : ""} onChange={(event) => pickTemplate(event.target.value)}>
            <option value="">Selecione um modelo</option>
            {stage.templateName && !template && <option value={`${stage.templateName}|${stage.templateLanguage}`}>{stage.templateName} (não aprovado / indisponível)</option>}
            {templates.map((item) => <option key={`${item.name}|${item.language}`} value={`${item.name}|${item.language}`}>{item.name} · {item.language}</option>)}
          </select>
          {templatesError && <span className="mt-1 block normal-case tracking-normal text-red-600">{templatesError}</span>}
        </label>
        <label className={labelClass}>Atraso mínimo (dias)
          <input inputMode="numeric" className={`${inputClass} mt-1`} value={String(stage.daysOverdue)} onChange={(event) => onChange({ daysOverdue: Number(event.target.value.replace(/\D/g, "") || 0) })} />
        </label>
        {stage.callNumber === 2 ? (
          <label className={labelClass}>Intervalo após a 1ª (dias)
            <input inputMode="numeric" className={`${inputClass} mt-1`} value={String(stage.minIntervalDays)} onChange={(event) => onChange({ minIntervalDays: Number(event.target.value.replace(/\D/g, "") || 0) })} />
          </label>
        ) : (
          <div className="flex min-w-0 items-end text-[11px] text-slate-500 dark:text-slate-400"><CalendarClock className="mr-1.5 h-3.5 w-3.5 shrink-0" />Sai a partir do atraso mínimo</div>
        )}
      </fieldset>

      {template && (
        <div className="min-w-0 space-y-2">
          <p className={labelClass}>Variáveis do modelo</p>
          <fieldset disabled={!canEdit} className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
            {stage.variables.map((key, index) => (
              <label key={index} className="flex min-w-0 items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] dark:bg-white/10">{`{{${index + 1}}}`}</span>
                <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
                <select className={`${inputClass} cursor-pointer`} value={key} onChange={(event) => onChange({ variables: stage.variables.map((item, position) => (position === index ? event.target.value as TemplateVariable : item)) })}>
                  {TEMPLATE_VARIABLES.map((variable) => <option key={variable.key} value={variable.key}>{variable.label}</option>)}
                </select>
              </label>
            ))}
          </fieldset>
          <div className="min-w-0 rounded-xl bg-[#e7f6d9] p-3 text-xs leading-relaxed text-slate-800 dark:bg-white/5 dark:text-slate-200">
            <p className="whitespace-pre-wrap break-words">{preview}</p>
          </div>
        </div>
      )}

      {canEdit && (
        <div className="mt-auto flex justify-end pt-2">
          <button type="button" className={primaryButton} disabled={saving} onClick={onSave}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}Salvar
          </button>
        </div>
      )}
    </section>
  );
}
