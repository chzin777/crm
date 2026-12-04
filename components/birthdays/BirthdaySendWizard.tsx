"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ClipboardCheck, FileText, Receipt, Smartphone, Users, XCircle } from "lucide-react";
import { usePhoneDisplay } from "@/hooks/usePhoneDisplay";
import Stepper, { Step } from "@/components/Stepper";
import { EntityDialog } from "@/components/EntityDialog";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { ChatPreview } from "@/components/WhatsAppPreview";
import { BULK_STARTED_EVENT, BulkJobProgress, BulkResultTabs, type BulkJobView, type BulkResultTab } from "@/components/BulkDispatchTracker";
import { CampaignMetricsPanel } from "@/components/CampaignMetricsPanel";
import type { BulkRecipient } from "@/components/BulkSendMessageDialog";
import { useMetaPricing } from "@/hooks/useMetaPricing";
import { useCrmTheme } from "@/hooks/useCrmTheme";
import { ATTENDANT_FIELDS } from "@/lib/attendant-variables";
import { ownTemplates } from "@/lib/meta-sample-templates";
import type { MetaPricingView } from "@/lib/meta-pricing-shared";

type ApiTemplate = { id: string; name: string; status: string; language: string; category?: string; body: string; footer: string; headerFormat: string | null; buttons?: { type: string; text: string }[] };
type ParamSource = "primeiro_nome" | "nome" | "telefone" | "nome_atendente" | "primeiro_nome_atendente" | "manual";
type TemplateParam = { source: ParamSource; value: string };

const PARAM_SOURCES: { value: ParamSource; label: string }[] = [
  { value: "primeiro_nome", label: "Primeiro nome" },
  { value: "nome", label: "Nome do contato" },
  { value: "telefone", label: "Telefone" },
  ...ATTENDANT_FIELDS.map((field) => ({ value: field.value as ParamSource, label: field.label })),
  { value: "manual", label: "Valor fixo" },
];
const CATEGORY_LABEL: Record<string, string> = { MARKETING: "Marketing", UTILITY: "Utilidade", AUTHENTICATION: "Autenticação" };
const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const int = (value: number) => value.toLocaleString("pt-BR");
const variableCount = (body: string) => new Set(body.match(/\{\{\d+\}\}/g) ?? []).size;
const validPhone = (phone: string) => phone.replace(/\D/g, "").length >= 10;
const fieldClass = "h-10 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]";
const primaryButton = "inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#051647] px-5 text-sm font-semibold text-white hover:bg-[#002187] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#C4D600] dark:text-[#051647]";

/** Preço (R$) de uma mensagem conforme a categoria do modelo; null se a categoria não for conhecida. */
export function unitPrice(pricing: MetaPricingView, category: string | undefined | null) {
  const normalized = (category ?? "").toUpperCase();
  if (normalized === "MARKETING") return pricing.marketing;
  if (normalized === "UTILITY") return pricing.utility;
  if (normalized === "AUTHENTICATION") return pricing.authentication;
  return null;
}

function resolveParam(param: TemplateParam, recipient?: BulkRecipient) {
  if (param.source === "manual") return param.value;
  if (param.source === "nome_atendente") return "[atendente do contato]";
  if (param.source === "primeiro_nome_atendente") return "[primeiro nome do atendente]";
  if (!recipient) return "";
  if (param.source === "primeiro_nome") return recipient.nome.trim().split(/\s+/)[0] ?? "";
  if (param.source === "nome") return recipient.nome.trim();
  return recipient.telefone;
}

function Section({ icon: Icon, title, hint, children }: { icon: typeof Users; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 space-y-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
      <header className="min-w-0">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white"><Icon className="h-4 w-4 shrink-0 text-[#002187] dark:text-[#C4D600]" />{title}</h3>
        {hint && <p className="mt-0.5 break-words text-[11px] text-slate-500 dark:text-slate-400">{hint}</p>}
      </header>
      {children}
    </section>
  );
}

/**
 * Envio de parabéns em 3 etapas (mesmo stepper da Nova campanha de /campanhas): destinatários, modelo aprovado pela
 * Meta com variáveis e prévia, e revisão com o custo estimado (contatos válidos × tarifa da categoria do modelo).
 * Sem mensagem livre: fora da janela de 24 h a Meta só entrega modelos aprovados.
 */
export function BirthdaySendWizard({ dispatchName, recipients, onClose }: { dispatchName: string; recipients: BulkRecipient[]; onClose: (sent: boolean) => void }) {
  const { isDark } = useCrmTheme();
  const phoneDisplay = usePhoneDisplay();
  const { pricing, loaded: pricingLoaded } = useMetaPricing();
  const [step, setStep] = useState(1);
  const valid = useMemo(() => recipients.filter((recipient) => validPhone(recipient.telefone)), [recipients]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(valid.map((recipient) => recipient.contactId)));
  const [templates, setTemplates] = useState<ApiTemplate[] | null>(null);
  const [templatesError, setTemplatesError] = useState("");
  const [template, setTemplate] = useState<ApiTemplate | null>(null);
  const [params, setParams] = useState<TemplateParam[]>([]);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const [job, setJob] = useState<BulkJobView | null>(null);
  const [resultTab, setResultTab] = useState<BulkResultTab>("destinatarios");
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/whatsapp/templates", { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as { data?: ApiTemplate[]; error?: string };
        if (!response.ok || !Array.isArray(body.data)) throw new Error(body.error ?? "Não foi possível carregar os modelos.");
        // Só modelos aprovados pela Meta (e da própria conta, sem os exemplos da Meta).
        if (!cancelled) setTemplates(ownTemplates(body.data).filter((item) => item.status === "APPROVED"));
      })
      .catch((cause: unknown) => { if (!cancelled) { setTemplates([]); setTemplatesError(cause instanceof Error ? cause.message : "Não foi possível carregar os modelos."); } });
    return () => { cancelled = true; };
  }, []);

  // Acompanha o lote enquanto o modal está aberto (a cada 1,5 s, até terminar).
  const jobId = job?.id;
  const jobActive = job?.status === "running";
  useEffect(() => {
    if (!jobId || !jobActive) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const poll = async () => {
      try {
        const response = await fetch(`/api/whatsapp/bulk-send/${jobId}?t=${Date.now()}`, { cache: "no-store", signal: controller.signal });
        const body = (await response.json().catch(() => null)) as { data?: BulkJobView } | null;
        if (response.ok && body?.data) {
          setJob(body.data);
          if (body.data.status !== "running") return;
        }
      } catch {
        if (controller.signal.aborted) return;
      }
      timer = setTimeout(() => void poll(), 1_500);
    };
    void poll();
    return () => { controller.abort(); if (timer) clearTimeout(timer); };
  }, [jobId, jobActive]);

  const selected = valid.filter((recipient) => selectedIds.has(recipient.contactId));
  const category = (template?.category ?? "").toUpperCase();
  const unit = template && pricingLoaded ? unitPrice(pricing, category) : null;
  const cost = unit === null ? null : selected.length * unit;
  const sample = selected[0];
  const previewText = template ? template.body.replace(/\{\{(\d+)\}\}/g, (_, n: string) => { const param = params[Number(n) - 1]; return (param && resolveParam(param, sample)) || `{{${n}}}`; }) + (template.footer ? `\n\n${template.footer}` : "") : "";

  const chooseTemplate = (name: string) => {
    const next = templates?.find((item) => `${item.name}|${item.language}` === name) ?? null;
    setTemplate(next);
    setParams(Array.from({ length: variableCount(next?.body ?? "") }, (_, index) => ({ source: index === 0 ? "primeiro_nome" : "manual", value: "" })));
    setError("");
  };

  const validate = (current: number) => {
    let message = "";
    if (current === 1 && selected.length === 0) message = "Selecione ao menos um aniversariante com telefone válido.";
    if (current === 2 && !template) message = "Escolha um modelo aprovado pela Meta.";
    if (current === 2 && template && params.some((param) => param.source === "manual" && !param.value.trim())) message = "Preencha o valor fixo de todas as variáveis do modelo.";
    setError(message);
    return !message;
  };

  const start = async () => {
    if (!template || !validate(1) || !validate(2)) return;
    setStarting(true);
    setError("");
    const form = new FormData();
    form.set("contactIds", JSON.stringify(selected.map((recipient) => recipient.contactId)));
    form.set("stageName", dispatchName);
    form.set("templateName", template.name);
    form.set("templateLanguage", template.language);
    form.set("templateParams", JSON.stringify(params));
    try {
      const response = await fetch("/api/whatsapp/bulk-send", { method: "POST", body: form });
      const body = (await response.json().catch(() => null)) as { data?: BulkJobView; error?: string } | null;
      if (!response.ok || !body?.data) throw new Error(body?.error ?? "Falha ao iniciar o envio.");
      setJob(body.data);
      window.dispatchEvent(new Event(BULK_STARTED_EVENT));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao iniciar o envio.");
    } finally {
      setStarting(false);
    }
  };

  const cancelJob = async () => {
    if (!job || !window.confirm("Cancelar o envio para os contatos que ainda estão na fila?")) return;
    setCancelling(true);
    try {
      await fetch(`/api/whatsapp/bulk-send/${job.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "cancel" }) });
    } finally {
      setCancelling(false);
    }
  };

  const toggle = (id: string) => setSelectedIds((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const finished = job?.status === "completed" || job?.status === "cancelled";
  const errorBox = error && <p role="alert" className="rounded-lg border border-[#F7915E]/40 bg-[#F7915E]/10 px-3 py-2 text-xs font-medium text-[#9a3d12] dark:text-[#F7915E]">{error}</p>;

  if (job) {
    return (
      <EntityDialog titleId="birthday-send-title" title="Envio de parabéns" description={`${dispatchName} · acompanhe o envio em tempo real.`} size="campaign-wizard" onClose={() => onClose(true)}>
        <div className="flex h-full min-h-0 flex-col gap-4">
          <BulkResultTabs tab={resultTab} onChange={setResultTab} firstLabel="Progresso" />
          <div key={resultTab} className="soft-pop-in custom-scrollbar min-h-0 flex-1 overflow-y-auto pr-1">
            {resultTab === "resultados" ? <CampaignMetricsPanel type="bulk" id={job.id} /> : <BulkJobProgress job={job} />}
          </div>
          <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
            {finished ? <span /> : (
              <button type="button" disabled={cancelling || job.status !== "running"} onClick={() => void cancelJob()} className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-semibold text-[#9a3d12] hover:bg-[#F7915E]/10 disabled:opacity-50 dark:text-[#F7915E]"><XCircle className="h-4 w-4" />{cancelling ? "Cancelando..." : "Cancelar envio"}</button>
            )}
            <button type="button" onClick={() => onClose(true)} className={primaryButton}>{finished ? <><CheckCircle2 className="h-4 w-4" />Concluir</> : "Continuar em segundo plano"}</button>
          </div>
        </div>
      </EntityDialog>
    );
  }

  return (
    <EntityDialog titleId="birthday-send-title" title="Envio em massa" description="Parabéns em 3 etapas, só com modelos aprovados pela Meta. O envio roda em segundo plano no servidor." size="campaign-wizard" onClose={() => { if (!starting) onClose(false); }}>
      <Stepper
        step={step}
        onStepChange={(next) => { setError(""); setStep(next); }}
        onFinalStepCompleted={() => void start()}
        validateStep={validate}
        backButtonText="Voltar"
        nextButtonText="Continuar"
        completeButtonText={starting ? "Iniciando..." : `Confirmar envio para ${int(selected.length)}`}
        nextButtonProps={{ disabled: starting || (step === 3 && (!template || selected.length === 0)) }}
        backButtonProps={{ disabled: starting }}
        indicator="numbers"
        orientation="horizontal"
        transition="slide"
        linear
        showFooter
        theme={isDark ? "dark" : "light"}
        accentColor="#C4D600"
        frame={false}
        radius={16}
        width="100%"
        className="min-h-0 flex-1"
      >
        <Step title="Destinatários" description="Quem recebe os parabéns">
          <div className="space-y-4">
            <Section icon={Users} title="Aniversariantes selecionados" hint={`Envio: ${dispatchName}. Bloqueados e já parabenizados nos últimos 30 dias são barrados também no servidor.`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{int(selected.length)} de {int(valid.length)} selecionados</p>
                <div className="flex gap-1">
                  <button type="button" onClick={() => setSelectedIds(new Set(valid.map((recipient) => recipient.contactId)))} className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-semibold text-[#002187] hover:bg-slate-100 dark:text-[#C4D600] dark:hover:bg-slate-800">Selecionar todos</button>
                  <button type="button" onClick={() => setSelectedIds(new Set())} className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800">Limpar</button>
                </div>
              </div>
              <ul className="custom-scrollbar max-h-[42dvh] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                {valid.length === 0 ? <li className="py-8 text-center text-xs text-slate-500">Nenhum contato com telefone válido.</li> : valid.map((recipient) => (
                  <li key={recipient.contactId}>
                    <label className={`flex min-w-0 cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 ${selectedIds.has(recipient.contactId) ? "" : "opacity-60"}`}>
                      <input type="checkbox" checked={selectedIds.has(recipient.contactId)} onChange={() => toggle(recipient.contactId)} className="h-4 w-4 shrink-0 cursor-pointer rounded accent-[#002187] dark:accent-[#C4D600]" />
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">{recipient.nome}</span><span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">{phoneDisplay.show(recipient.telefone)}</span></span>
                    </label>
                  </li>
                ))}
              </ul>
              {recipients.length > valid.length && <p className="flex items-center gap-1 text-[11px] text-[#9a3d12] dark:text-[#F7915E]"><AlertTriangle className="h-3.5 w-3.5 shrink-0" />{int(recipients.length - valid.length)} contato(s) sem telefone válido ficaram de fora.</p>}
            </Section>
            {errorBox}
          </div>
        </Step>
        <Step title="Modelo" description="Modelo aprovado, variáveis e prévia">
          <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div className="min-w-0 space-y-4">
              <Section icon={FileText} title="Modelo oficial aprovado pela Meta" hint="Fora da janela de 24 h a Meta só entrega modelos aprovados: não há opção de mensagem livre.">
                {templates === null ? <LoadingSpinner label="Carregando modelos..." className="w-full justify-center py-4" /> : templates.length === 0 ? (
                  <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">{templatesError || "Nenhum modelo aprovado pela Meta. Crie e envie um modelo para análise em /modelos."}</p>
                ) : (
                  <label className="block space-y-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <span>Modelo <span aria-hidden="true" className="text-red-600 dark:text-red-400">*</span></span>
                    <select value={template ? `${template.name}|${template.language}` : ""} onChange={(event) => chooseTemplate(event.target.value)} className={`${fieldClass} cursor-pointer`} aria-required="true">
                      <option value="">Selecione um modelo aprovado...</option>
                      {templates.map((item) => <option key={item.id} value={`${item.name}|${item.language}`}>{item.name} · {CATEGORY_LABEL[(item.category ?? "").toUpperCase()] ?? "Categoria desconhecida"}</option>)}
                    </select>
                  </label>
                )}
                {template && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Categoria <b className="text-slate-700 dark:text-slate-200">{CATEGORY_LABEL[category] ?? "desconhecida"}</b> · tarifa da Meta {unit === null ? (pricingLoaded ? "indisponível" : "carregando...") : <b className="text-slate-700 dark:text-slate-200">{brl(unit)} por mensagem entregue</b>}
                  </p>
                )}
                {template && params.map((param, index) => (
                  <div key={index} className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-2">
                    <span className="rounded-md bg-[#002187]/10 px-1.5 py-0.5 text-center font-mono text-[11px] font-bold text-[#002187] dark:bg-[#C4D600]/15 dark:text-[#C4D600]">{`{{${index + 1}}}`}</span>
                    <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
                      <select value={param.source} aria-label={`Conteúdo da variável ${index + 1}`} onChange={(event) => setParams((current) => current.map((item, i) => (i === index ? { ...item, source: event.target.value as ParamSource } : item)))} className={`${fieldClass} cursor-pointer`}>{PARAM_SOURCES.map((source) => <option key={source.value} value={source.value}>{source.label}</option>)}</select>
                      {param.source === "manual" && <input value={param.value} aria-label={`Valor fixo da variável ${index + 1}`} onChange={(event) => setParams((current) => current.map((item, i) => (i === index ? { ...item, value: event.target.value } : item)))} placeholder="Texto fixo" className={fieldClass} />}
                    </div>
                  </div>
                ))}
              </Section>
              {errorBox}
            </div>
            <aside aria-label="Prévia no WhatsApp" className="min-w-0 lg:sticky lg:top-0 lg:self-start">
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300"><Smartphone className="h-3.5 w-3.5" />Como o cliente recebe{sample ? ` (${sample.nome.split(/\s+/)[0]})` : ""}</p>
              {template ? <ChatPreview text={previewText} files={[]} /> : <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-400 dark:border-slate-700">Escolha um modelo para ver a prévia.</p>}
            </aside>
          </div>
        </Step>
        <Step title="Revisão" description="Conferência e custo">
          <div className="space-y-4">
            <Section icon={ClipboardCheck} title="Revisão antes de confirmar">
              <dl className="grid gap-2 sm:grid-cols-2">
                {[
                  { label: "Envio", value: dispatchName, onEdit: undefined },
                  { label: "Contatos válidos", value: `${int(selected.length)} aniversariante${selected.length === 1 ? "" : "s"}`, onEdit: () => setStep(1) },
                  { label: "Modelo", value: template ? `${template.name} (${CATEGORY_LABEL[category] ?? "categoria desconhecida"})` : "—", onEdit: () => setStep(2) },
                  { label: "Variáveis", value: params.length ? params.map((param, index) => `{{${index + 1}}} ${param.source === "manual" ? `"${param.value}"` : PARAM_SOURCES.find((source) => source.value === param.source)?.label}`).join(" · ") : "Sem variáveis", onEdit: params.length ? () => setStep(2) : undefined },
                ].map((item) => (
                  <div key={item.label} className="min-w-0 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
                    <dt className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{item.label}{item.onEdit && <button type="button" onClick={item.onEdit} className="cursor-pointer text-[11px] font-semibold normal-case tracking-normal text-[#002187] hover:underline dark:text-[#C4D600]">Editar</button>}</dt>
                    <dd className="mt-1 break-words text-sm font-semibold text-slate-900 dark:text-white">{item.value}</dd>
                  </div>
                ))}
              </dl>
              {template && <div className="rounded-xl border border-slate-200 p-3 text-[13px] text-slate-800 dark:border-slate-700 dark:text-slate-100"><p className="mb-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"><Smartphone className="h-3 w-3" />Mensagem</p><p className="whitespace-pre-wrap break-words">{previewText}</p></div>}
            </Section>
            <section aria-label="Custo estimado" className="rounded-2xl border border-[#C4D600]/40 bg-[#C4D600]/10 p-4">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300"><Receipt className="h-3.5 w-3.5" />Custo estimado na Meta</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#051647] dark:text-white">{cost === null ? (template && !pricingLoaded ? "Calculando..." : "Indisponível") : brl(cost)}</p>
              <p className="mt-1 break-words text-[11px] text-slate-600 dark:text-slate-300">
                {unit === null ? "Não foi possível identificar a tarifa da categoria deste modelo." : `${int(selected.length)} contato${selected.length === 1 ? "" : "s"} válido${selected.length === 1 ? "" : "s"} × ${brl(unit)} (tarifa de ${CATEGORY_LABEL[category]?.toLowerCase()}). A Meta cobra por mensagem entregue; quem já foi parabenizado ou está bloqueado é pulado, então o valor real pode ser menor.`}
              </p>
            </section>
            {errorBox}
          </div>
        </Step>
      </Stepper>
    </EntityDialog>
  );
}
