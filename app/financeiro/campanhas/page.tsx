"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Ban, Braces, CheckCircle2, ChevronDown, ClipboardCheck, Copy, FileText, Flag, Hourglass, Loader2, Megaphone, Pause, PhoneOff, Play, Plus, RefreshCw, Send,
  ShieldCheck, Smartphone, Users, Wallet, AlertTriangle, Zap,
} from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import Stepper, { Step } from "@/components/Stepper";
import { ChannelCard, ReviewItem, WhatsAppPreview, WizardSection } from "@/components/campaigns/CampaignWizardParts";
import { useToast } from "@/components/ToastProvider";
import { useCrmTheme } from "@/hooks/useCrmTheme";
import { usePermissions } from "@/hooks/usePermissions";
import { BILLING_BRANDS, CALL_LABEL, TEMPLATE_VARIABLES, brandLabel, brandMessage, parseCallNumber, type BillingBrand, type CallNumber, type PlanSummary, type TemplateVariable } from "@/lib/billing/rules";
import {
  campaignPayload, EXAMPLE_VALUES, fitVariables, livePreview, stageDefaults, validateBillingStep, variableLabel,
  type BillingWizardState, type WizardStage, type WizardTemplate,
} from "@/lib/billing/wizard";
import {
  BillingFiltersForm, PageHeader, StatusBadge, brDateTime, cardClass, defaultFilters, filtersBody, filtersFromQuery, ghostButton, inputClass, money, primaryButton, readJson, shiftDay, titleName, today,
  type FilterState,
} from "@/components/financeiro/shared";

type Campaign = {
  id: string; name: string; callNumber: number; templateName: string; status: string; pauseReason: string | null; allowSkip: boolean;
  brand: string | null; automatic: boolean;
  createdAt: string; finishedAt: string | null; createdByName: string | null; counts: Record<string, number>;
};
type Preview = {
  summary: PlanSummary;
  rule: { callNumber: number; daysOverdue: number; minIntervalDays: number };
  template: { name: string; language: string; body: string } | null;
  sample: { name: string; params: string[]; values?: Record<TemplateVariable, string> } | null;
  rows: { cpf: string; name: string; store: string; phone: string | null; status: string; reason: string | null; amount: number; daysLate: number; titles: number }[];
};
type Loadable<T> = { loading: boolean; data?: T; error?: string };

const CAMPAIGN_STATUS: Record<string, { label: string; className: string }> = {
  sending: { label: "Enviando", className: "bg-blue-50 text-[#002187] dark:bg-blue-500/10 dark:text-blue-300" },
  paused: { label: "Pausada", className: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300" },
  done: { label: "Concluída", className: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" },
  cancelled: { label: "Cancelada", className: "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-400" },
};

const sum = (counts: Record<string, number>, keys: string[]) => keys.reduce((total, key) => total + (counts[key] ?? 0), 0);
const int = (value: number) => value.toLocaleString("pt-BR");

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

  // Atalho da Régua (?nova=1&call=2&stage=call1...): abre o assistente já na chamada e com os filtros do estágio.
  const [shortcut, setShortcut] = useState<{ call: CallNumber; search: string } | null>(null);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.get("nova") !== "1" || !canSend) return;
    const timer = setTimeout(() => { setShortcut({ call: parseCallNumber(query.get("call")) ?? 1, search: window.location.search }); setCreating(true); }, 0);
    return () => clearTimeout(timer);
  }, [canSend]);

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
    <main className="min-w-0 space-y-5 px-0 pb-6 pt-1 sm:p-8 laptop:space-y-4 laptop:px-0 laptop:pt-1">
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
                    <div className="mt-1 flex min-w-0 flex-wrap gap-1">
                      {campaign.automatic && <span className="inline-flex items-center gap-1 rounded-full bg-[#051647] px-1.5 py-0.5 text-[10px] font-bold text-[#C4D600] dark:bg-[#C4D600] dark:text-[#051647]"><Zap className="h-2.5 w-2.5" />Automática</span>}
                      {campaign.brand && <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${campaign.brand === "zeis" ? "bg-[#F7915E]/15 text-[#9a3d12] dark:text-[#F7915E]" : "bg-[#002187]/10 text-[#002187] dark:bg-[#C4D600]/15 dark:text-[#C4D600]"}`}>{brandLabel(campaign.brand)}</span>}
                    </div>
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

      {creating && <NewCampaignDialog initialCall={shortcut?.call} initialSearch={shortcut?.search} onClose={() => { setCreating(false); setShortcut(null); }} onCreated={() => { setCreating(false); setShortcut(null); void load(); }} />}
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

/* ------------------------------------------------------------------ */
/* Nova campanha de cobrança: mesmo assistente do "Nova campanha"      */
/* ------------------------------------------------------------------ */

const postJson = (url: string, body: unknown) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

function NewCampaignDialog({ onClose, onCreated, initialCall, initialSearch }: { onClose: () => void; onCreated: () => void; initialCall?: CallNumber; initialSearch?: string }) {
  const toast = useToast();
  const { isDark } = useCrmTheme();
  const [step, setStep] = useState(1);
  const [name, setName] = useState(`Cobrança ${today().split("-").reverse().join("/")}`);
  const [callNumber, setCallNumber] = useState<CallNumber>(initialCall ?? 1);
  const [allowSkip, setAllowSkip] = useState(false);
  const [filters, setFilters] = useState<FilterState>(() => filtersFromQuery(initialSearch ?? "", { ...defaultFilters(), dueTo: shiftDay(today(), -1) }));
  const [stores, setStores] = useState<{ code: string; name: string }[]>([]);
  const [stages, setStages] = useState<WizardStage[]>([]);
  const [templates, setTemplates] = useState<Loadable<WizardTemplate[]>>({ loading: true });
  const [chosenTemplate, setChosenTemplate] = useState<WizardTemplate | null>(null);
  const [chosenVariables, setChosenVariables] = useState<TemplateVariable[]>([]);
  // Modelo trocado à mão: a troca de chamada não sobrescreve mais a escolha.
  const [templateTouched, setTemplateTouched] = useState(false);
  // Marca do modelo da régua (null = segue a escolhida na Régua para a chamada).
  const [brandChoice, setBrandChoice] = useState<BillingBrand | null>(null);
  const [audienceResult, setAudienceResult] = useState<{ key: string; data?: Preview; error?: string } | null>(null);
  const [final, setFinal] = useState<Loadable<Preview> | null>(null);
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState("");
  const audienceRequest = useRef(0);

  useEffect(() => {
    let active = true;
    postJson("/api/financeiro/clientes", { filters: filtersBody(defaultFilters()) })
      .then((response) => readJson<{ stores: { code: string; name: string }[] }>(response))
      .then((data) => { if (active) setStores(data.stores); })
      .catch(() => undefined);
    fetch("/api/financeiro/regua", { cache: "no-store" })
      .then((response) => readJson<{ stages: WizardStage[] }>(response))
      .then((data) => { if (active) setStages(data.stages); })
      .catch(() => undefined);
    fetch("/api/financeiro/templates", { cache: "no-store" })
      .then((response) => readJson<{ templates: WizardTemplate[] }>(response))
      .then((data) => { if (active) setTemplates({ loading: false, data: data.templates }); })
      .catch((error: unknown) => { if (active) setTemplates({ loading: false, error: error instanceof Error ? error.message : "Não foi possível carregar os modelos." }); });
    return () => { active = false; };
  }, []);

  // Modelo padrão da chamada na Régua (preenchido sozinho; pode trocar).
  const defaults = useMemo(() => stageDefaults(stages, templates.data ?? [], callNumber, brandChoice), [stages, templates.data, callNumber, brandChoice]);
  // Sem troca manual, valem o modelo e as variáveis da chamada na régua.
  const template = templateTouched ? chosenTemplate : defaults.template;
  const variables = templateTouched ? chosenVariables : defaults.variables;
  const editVariable = (index: number, key: TemplateVariable) => {
    setTemplateTouched(true);
    setChosenTemplate(template);
    setChosenVariables(variables.map((item, i) => (i === index ? key : item)));
  };

  // Público: auditoria ao vivo (encontrados, aptos, número inválido, já receberam) a cada mudança de filtro/chamada.
  const audienceKey = JSON.stringify({ callNumber, allowSkip: callNumber > 1 && allowSkip, filters: filtersBody(filters) });
  useEffect(() => {
    const id = ++audienceRequest.current;
    const timer = setTimeout(() => {
      postJson("/api/financeiro/campanhas/preview", { ...(JSON.parse(audienceKey) as object), name: "Prévia", audienceOnly: true })
        .then((response) => readJson<Preview>(response))
        .then((data) => { if (audienceRequest.current === id) setAudienceResult({ key: audienceKey, data }); })
        .catch((error: unknown) => { if (audienceRequest.current === id) setAudienceResult({ key: audienceKey, error: error instanceof Error ? error.message : "Não foi possível calcular o público." }); });
    }, 500);
    return () => clearTimeout(timer);
  }, [audienceKey]);
  const audience: Loadable<Preview> = { loading: audienceResult?.key !== audienceKey, data: audienceResult?.data, error: audienceResult?.key === audienceKey ? audienceResult.error : undefined };

  const state: BillingWizardState = { name, callNumber, allowSkip, audience: audience.loading ? null : audience.data?.summary ?? null, template, variables, brand: templateTouched ? null : defaults.brand };
  const sampleValues = audience.data?.sample?.values ?? null;
  const previewBody = livePreview(template, variables, sampleValues);
  const stage = defaults.stage;
  const reviewSummary = final?.data?.summary ?? audience.data?.summary ?? null;

  async function loadFinal() {
    setFinal({ loading: true });
    try {
      const data = await readJson<Preview>(await postJson("/api/financeiro/campanhas/preview", campaignPayload(state, filtersBody(filters))));
      setFinal({ loading: false, data });
    } catch (error) {
      setFinal({ loading: false, error: error instanceof Error ? error.message : "Não foi possível conferir o público." });
    }
  }

  async function dispatch() {
    const error = validateBillingStep(4, state);
    if (error) { setFormError(error); return; }
    const eligible = final?.data?.summary.eligible ?? 0;
    if (!eligible) { setFormError(final?.error ?? "Nenhum cliente apto para receber esta chamada."); return; }
    if (!window.confirm(`Enviar a ${CALL_LABEL[callNumber]} para ${eligible} cliente(s)?`)) return;
    setSending(true);
    setFormError("");
    try {
      await readJson(await postJson("/api/financeiro/campanhas", campaignPayload(state, filtersBody(filters))));
      toast.success("Campanha iniciada", `${eligible} envio(s) na fila`);
      onCreated();
    } catch (failure) {
      setFormError(failure instanceof Error ? failure.message : "Não foi possível iniciar.");
    } finally {
      setSending(false);
    }
  }

  const chooseTemplate = (key: string) => {
    const next = (templates.data ?? []).find((item) => `${item.name}|${item.language}` === key) ?? null;
    setTemplateTouched(true);
    setChosenTemplate(next);
    setChosenVariables(next ? fitVariables(next.name === defaults.template?.name ? defaults.variables : variables, next.params) : []);
    setFormError("");
  };

  return (
    <EntityDialog
      titleId="nova-campanha-cobranca"
      title="Nova campanha de cobrança"
      description="Chamada, público, mensagem e revisão em 4 etapas. O envio roda em segundo plano no servidor."
      size="campaign-wizard"
      onClose={() => { if (!sending) onClose(); }}
    >
      <Stepper
        step={step}
        onStepChange={(next) => {
          setFormError("");
          setStep(next);
          if (next === 4) void loadFinal();
        }}
        onFinalStepCompleted={() => void dispatch()}
        validateStep={(current) => {
          const error = validateBillingStep(current, state);
          setFormError(error);
          return !error;
        }}
        backButtonText="Voltar"
        nextButtonText="Continuar"
        completeButtonText={sending ? "Disparando..." : `Disparar agora${final?.data?.summary.eligible ? ` (${int(final.data.summary.eligible)})` : ""}`}
        nextButtonProps={{ disabled: sending || (step === 4 && (!final?.data?.summary.eligible || final.loading)) }}
        backButtonProps={{ disabled: sending }}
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
        <Step title="Identificação e chamada" description="Nome e etapa da régua">
          <div className="space-y-4">
            <WizardSection icon={Megaphone} title="Campanha" hint="Nome para encontrar depois no acompanhamento.">
              <div className="grid gap-3 md:grid-cols-2">
                <label className="block space-y-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300"><span>Nome da campanha <span aria-hidden="true" className="text-red-600 dark:text-red-400">*</span></span><input value={name} maxLength={120} onChange={(event) => { setName(event.target.value); setFormError(""); }} aria-required="true" className={inputClass} /></label>
                <div className="space-y-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300"><span>Canal de envio</span><ChannelCard /></div>
              </div>
            </WizardSection>
            <WizardSection icon={Flag} title="Chamada da cobrança" hint="Etapa da Régua de Cobrança: define o atraso mínimo, o intervalo e o modelo padrão.">
              <div role="radiogroup" aria-label="Chamada da cobrança" className="grid gap-2 sm:grid-cols-2">
                {(stages.length ? stages.map((item) => item.callNumber) : [1, 2]).map((number) => {
                  const info = stages.find((item) => item.callNumber === number);
                  const active = callNumber === number;
                  return (
                    <button
                      key={number}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => { setCallNumber(number); setFormError(""); }}
                      className={`flex min-w-0 cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-left transition-colors ${active ? "border-[#002187] bg-[#002187]/5 ring-1 ring-[#002187]/30 dark:border-[#C4D600] dark:bg-[#C4D600]/10 dark:ring-[#C4D600]/30" : "border-slate-200 hover:border-slate-300 dark:border-slate-700 dark:hover:border-slate-600"}`}
                    >
                      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${active ? "bg-[#002187] text-white dark:bg-[#C4D600] dark:text-[#051647]" : "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-300"}`}>{number}ª</span>
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">{number}ª Chamada</span>
                        <span className="mt-0.5 block break-words text-[11px] text-slate-500 dark:text-slate-400">
                          {info ? `Atraso mín. ${info.daysOverdue} dia(s)${number > 1 ? ` · ${info.minIntervalDays} dia(s) após a ${number - 1}ª` : ""} · ${info.templateName ? `modelo ${info.templateName}` : "sem modelo na régua"}` : "Carregando a régua..."}
                        </span>
                        {info && !info.isActive && <span className="mt-1 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300">Inativa na régua · não envia</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
              {stages.find((item) => item.callNumber === callNumber)?.isActive === false && (
                <p role="status" className="rounded-lg border border-[#F7915E]/40 bg-[#F7915E]/10 p-2.5 text-xs text-[#9a3d12] dark:text-[#F7915E]">
                  Esta chamada está inativa na Régua de Cobrança: você pode montar e conferir a campanha, mas o envio só é liberado depois de ativar a etapa.
                </p>
              )}
              {callNumber > 1 && (
                <label className="flex min-w-0 cursor-pointer items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[#F7915E]" checked={allowSkip} onChange={(event) => setAllowSkip(event.target.checked)} />
                  <span className="min-w-0 break-words">Permitir {callNumber}ª chamada sem a {callNumber - 1}ª enviada antes (ignora ordem e intervalo mínimo da régua).</span>
                </label>
              )}
            </WizardSection>
            {formError && <WizardError text={formError} />}
          </div>
        </Step>

        <Step title="Público e filtros" description="Inadimplentes e auditoria">
          <div className="space-y-4">
            <WizardSection icon={Users} title="Público" hint="Títulos em aberto do VMSet. Cada cliente recebe uma única mensagem por chamada.">
              <BillingFiltersForm value={filters} onChange={(next) => { setFilters(next); setFormError(""); }} stores={stores} />
            </WizardSection>
            <WizardSection icon={ShieldCheck} title="Auditoria do público" hint="Quem fica de fora nunca entra na fila de envio.">
              <AudienceAudit state={audience} />
            </WizardSection>
            {formError && <WizardError text={formError} />}
          </div>
        </Step>

        <Step title="Mensagem" description="Modelo, variáveis e prévia">
          <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div className="min-w-0 space-y-4">
              <WizardSection icon={FileText} title="Modelo oficial aprovado pela Meta" hint="A cobrança sai fora da janela de 24 h: só modelos aprovados são entregues.">
                {templates.loading ? (
                  <p className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="h-3.5 w-3.5 animate-spin" />Carregando modelos...</p>
                ) : templates.error ? (
                  <WizardError text={templates.error} />
                ) : (
                  <div className="space-y-3">
                  <div role="radiogroup" aria-label="Modelo da régua" className="grid min-w-0 gap-2 sm:grid-cols-2">
                    {BILLING_BRANDS.map((item) => {
                      const selected = !templateTouched && defaults.brand === item.id;
                      const slot = stage ? brandMessage({ zeisTemplateName: null, zeisTemplateLanguage: "pt_BR", zeisVariables: [], brand: "oticas", ...stage }, item.id) : null;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          disabled={!slot?.templateName}
                          title={slot?.templateName ? undefined : `A ${CALL_LABEL[callNumber]} não tem modelo ${item.label} na Régua`}
                          onClick={() => { setBrandChoice(item.id); setTemplateTouched(false); setFormError(""); }}
                          className={`flex min-w-0 cursor-pointer flex-col items-start rounded-lg border-2 px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${selected ? "border-[#002187] bg-[#002187]/[0.04] dark:border-[#C4D600] dark:bg-[#C4D600]/10" : "border-slate-200 hover:border-slate-300 dark:border-slate-700 dark:hover:border-slate-600"}`}
                        >
                          <span className="flex items-center gap-1.5 text-xs font-bold text-[#051647] dark:text-white">
                            Modelo {item.label}
                            {stage?.brand === item.id && <span className="rounded-full bg-[#C4D600]/25 px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#051647] dark:text-[#eaf28b]">Padrão</span>}
                          </span>
                          <span className="mt-0.5 w-full truncate text-[11px] font-normal text-slate-500 dark:text-slate-400">{slot?.templateName ?? "Não configurado na Régua"}</span>
                        </button>
                      );
                    })}
                  </div>
                  <label className="block space-y-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <span className="flex flex-wrap items-center gap-1.5">Modelo
                      {template && !templateTouched && defaults.template && template.name === defaults.template.name && <span className="rounded-full bg-[#C4D600]/25 px-2 py-0.5 text-[10px] font-semibold text-[#051647] dark:text-[#eaf28b]">{brandLabel(defaults.brand)} · {CALL_LABEL[callNumber]} na régua</span>}
                      {templateTouched && template && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300">Modelo avulso</span>}
                    </span>
                    <select value={template ? `${template.name}|${template.language}` : ""} onChange={(event) => chooseTemplate(event.target.value)} className={`${inputClass} cursor-pointer`}>
                      <option value="">Escolha o modelo</option>
                      {(templates.data ?? []).map((item) => <option key={`${item.name}|${item.language}`} value={`${item.name}|${item.language}`}>{item.name} ({item.language}) · {item.params} variável(is)</option>)}
                    </select>
                    {!defaults.template && stage && <span className="block text-[11px] font-normal text-slate-500 dark:text-slate-400">A {CALL_LABEL[callNumber]} não tem modelo {brandLabel(defaults.brand)} na Régua: escolha um aqui.</span>}
                  </label>
                  </div>
                )}
              </WizardSection>
              {template && template.params > 0 && (
                <WizardSection icon={Braces} title="Variáveis do modelo" hint="Cada {{n}} recebe um dado da cobrança do cliente.">
                  <div className="space-y-2">
                    {variables.map((key, index) => (
                      <label key={`var-${index}`} className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-2 text-[11px] font-semibold text-slate-600 sm:grid-cols-[2.75rem_minmax(0,1fr)_minmax(0,1fr)] dark:text-slate-300">
                        <span className="rounded-md bg-[#002187]/10 px-1.5 py-0.5 text-center font-mono font-bold text-[#002187] dark:bg-[#C4D600]/15 dark:text-[#C4D600]">{`{{${index + 1}}}`}</span>
                        <select value={key} onChange={(event) => editVariable(index, event.target.value as TemplateVariable)} aria-label={`Conteúdo da variável ${index + 1}`} className="h-9 min-w-0 cursor-pointer rounded-lg border border-slate-200 bg-white px-2 text-xs font-normal dark:border-slate-700 dark:bg-slate-900">
                          {TEMPLATE_VARIABLES.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
                        </select>
                        <span className="col-span-2 truncate pl-[3.25rem] text-[11px] font-normal text-slate-500 sm:col-span-1 sm:pl-0 dark:text-slate-400" title={(sampleValues ?? EXAMPLE_VALUES)[key]}>ex.: {(sampleValues ?? EXAMPLE_VALUES)[key]}</span>
                      </label>
                    ))}
                  </div>
                </WizardSection>
              )}
              {formError && <WizardError text={formError} />}
            </div>
            <aside aria-label="Prévia no WhatsApp" className="min-w-0 lg:sticky lg:top-0 lg:self-start">
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300"><Smartphone className="h-3.5 w-3.5" />Como o cliente recebe{audience.data?.sample ? ` · ${titleName(audience.data.sample.name)}` : ""}</p>
              <WhatsAppPreview businessName="Óticas Brasil" media={[]} headerText={template?.headerText} body={previewBody} footer={template?.footer} buttons={template?.buttons ?? []} />
            </aside>
          </div>
        </Step>

        <Step title="Revisão e disparo" description="Conferência antes de enviar">
          <div className="space-y-4">
            <section aria-label="Revisão da campanha" className="space-y-3">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white"><ClipboardCheck className="h-4 w-4 text-[#002187] dark:text-[#C4D600]" />Revisão antes de confirmar</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                <ReviewItem label="Campanha" icon={Megaphone} value={name || "—"} detail="WhatsApp · envio imediato pela fila" onEdit={() => setStep(1)} />
                <ReviewItem label="Chamada" icon={Flag} value={`${callNumber}ª Chamada`} detail={stage ? `Atraso mín. ${stage.daysOverdue} dia(s)${callNumber > 1 ? ` · ${allowSkip ? `sem exigir a ${callNumber - 1}ª` : `${stage.minIntervalDays} dia(s) após a ${callNumber - 1}ª`}` : ""}` : undefined} onEdit={() => setStep(1)} />
                <ReviewItem label="Público apto" icon={Users} value={<span className="tabular-nums">{reviewSummary ? `${int(reviewSummary.eligible)} cliente${reviewSummary.eligible === 1 ? "" : "s"}` : "Calculando..."}</span>} detail={reviewSummary ? `${money(reviewSummary.amount)} em aberto` : undefined} onEdit={() => setStep(2)} />
                <ReviewItem label="Modelo" icon={FileText} value={template ? `${template.name}${state.brand ? ` · ${brandLabel(state.brand)}` : " · avulso"}` : "—"} detail={variables.length ? variables.map((key, index) => `{{${index + 1}}} ${variableLabel(key)}`).join(" · ") : "Sem variáveis"} onEdit={() => setStep(3)} />
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-700">
                <header className="px-3.5 pt-2.5"><h4 className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"><Smartphone className="h-3 w-3" />Mensagem</h4></header>
                <div className="custom-scrollbar max-h-48 space-y-1.5 overflow-y-auto px-3.5 pb-2.5 pt-1.5 text-[13px] leading-snug text-slate-800 dark:text-slate-100">
                  {template?.headerText && <p className="font-semibold">{template.headerText}</p>}
                  <p className="whitespace-pre-wrap break-words">{previewBody || <span className="text-slate-400">Sem texto.</span>}</p>
                  {template?.footer && <p className="text-[11px] text-slate-500 dark:text-slate-400">{template.footer}</p>}
                </div>
              </div>
            </section>
            <WizardSection icon={ShieldCheck} title="Auditoria final" hint="Conferida agora com o modelo escolhido; a trava por título + chamada impede envio duplicado.">
              <AudienceAudit state={final ?? { loading: true }} />
            </WizardSection>
            {formError && <WizardError text={formError} />}
            {final?.data && (
              <p role="status" className="flex min-w-0 items-center gap-1.5 rounded-lg border border-[#C4D600]/40 bg-[#C4D600]/10 px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200">
                <Send className="h-3.5 w-3.5 shrink-0 text-[#002187] dark:text-[#C4D600]" />
                <span className="min-w-0 break-words">
                  <b className="tabular-nums">{int(final.data.summary.eligible)} apto{final.data.summary.eligible === 1 ? "" : "s"}</b>
                  {final.data.summary.invalidPhone ? ` · ${int(final.data.summary.invalidPhone)} com número inválido` : ""}
                  {final.data.summary.duplicate ? ` · ${int(final.data.summary.duplicate)} já receberam esta chamada${final.data.summary.duplicatePhone ? ` (${int(final.data.summary.duplicatePhone)} pelo mesmo número)` : ""}` : ""}
                  {" · "}{money(final.data.summary.amount)} a cobrar
                </span>
              </p>
            )}
          </div>
        </Step>
      </Stepper>
    </EntityDialog>
  );
}

function WizardError({ text }: { text: string }) {
  return <p role="alert" className="flex items-start gap-2 break-words rounded-lg border border-[#F7915E]/40 bg-[#F7915E]/10 px-3 py-2 text-xs font-medium text-[#9a3d12] dark:text-[#F7915E]"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{text}</p>;
}

/** Contador de audiência com auditoria dos bloqueios (mesmo papel do resumo de público do Marketing). */
function AudienceAudit({ state }: { state: Loadable<Preview> }) {
  if (state.error) return <WizardError text={state.error} />;
  const data = state.data;
  if (!data) return <p className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="h-3.5 w-3.5 animate-spin" />Calculando o público...</p>;
  const { summary } = data;
  return (
    <div className={`min-w-0 space-y-3 transition-opacity ${state.loading ? "opacity-60" : ""}`}>
      <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-5">
        <AuditStat icon={Users} label="Encontrados no filtro" value={summary.found} hint="Clientes com título em aberto nos filtros escolhidos." />
        <AuditStat icon={CheckCircle2} label="Aptos para disparo" value={summary.eligible} tone="good" hint="Número válido e ainda não receberam esta chamada para estes títulos." />
        <AuditStat icon={PhoneOff} label="Número inválido" value={summary.invalidPhone} tone="warn" hint="Sem celular válido, marcado como inválido ou descadastrado (SAIR). Nunca entram na fila." />
        <AuditStat icon={Copy} label="Já receberam" value={summary.duplicate} tone="warn" hint="Já receberam esta chamada para o mesmo título ou mesmo telefone: a trava anti-duplicidade impede reenvio." />
        <AuditStat icon={Hourglass} label="Fora da régua" value={summary.notReady} hint="Ainda não atingiram o atraso mínimo ou o intervalo depois da 1ª chamada." />
      </div>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
        <Wallet className="h-3.5 w-3.5 text-[#002187] dark:text-[#C4D600]" />Valor a cobrar dos aptos: <strong>{money(summary.amount)}</strong>
        {state.loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" aria-label="Atualizando" />}
      </p>
      {data.rows.length > 0 && (
        <details className="group rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700">
          <summary className="cursor-pointer list-none text-[11px] font-semibold text-slate-600 marker:hidden dark:text-slate-300"><span className="inline-flex items-center gap-1"><ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />Ver clientes ({data.rows.length}{data.rows.length === 200 ? "+" : ""})</span></summary>
          <ul className="mt-2 max-h-64 min-w-0 space-y-1 overflow-y-auto overscroll-contain">
            {data.rows.map((row) => (
              <li key={row.cpf} className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs dark:bg-white/5">
                <span className="min-w-0 flex-1 truncate font-medium text-slate-800 dark:text-slate-100">{titleName(row.name)}</span>
                <span className="text-slate-500">{money(row.amount)} · {row.daysLate}d</span>
                <span className="flex min-w-0 max-w-full items-center gap-1"><StatusBadge status={row.status === "eligible" ? "pending" : row.status} /></span>
                {row.reason && <span className="w-full min-w-0 break-words text-[10px] text-slate-400">{row.reason}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function AuditStat({ icon: Icon, label, value, hint, tone }: { icon: typeof Users; label: string; value: number; hint: string; tone?: "good" | "warn" }) {
  const color = tone === "good" ? "text-emerald-700 dark:text-emerald-300" : tone === "warn" && value ? "text-[#b4521f] dark:text-[#F7915E]" : "text-slate-900 dark:text-white";
  return (
    <div title={hint} className="flex min-w-0 items-center gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-700">
      <Icon className={`h-4 w-4 shrink-0 ${color}`} />
      <div className="min-w-0">
        <p className={`text-sm font-bold tabular-nums ${color}`}>{int(value)}</p>
        <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">{label}</p>
      </div>
    </div>
  );
}
