"use client";

import { useEffect, useState } from "react";
import { CalendarRange, Gift, Package, Pencil, Plus, Power, ShieldCheck, Trash2 } from "lucide-react";
import Stepper, { Step } from "@/components/Stepper";
import { EntityDialog } from "@/components/EntityDialog";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { CustomSelect } from "@/components/CustomSelect";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useToast } from "@/components/ToastProvider";
import { usePermissions } from "@/hooks/usePermissions";
import { useCrmTheme } from "@/hooks/useCrmTheme";
import { EmptyState, cardClass } from "@/components/dashboard/DashboardKit";
import { api, ghostButton, inputClass, labelClass, primaryButton } from "@/components/brasil-points/shared";
import { BENEFIT_LABELS, NOTIFY_PARAMS, REFERRED_BENEFITS, REFERRER_BENEFITS, benefitText } from "@/lib/referrals/shared";
import { brl, fmtDate, isLiveNow, type Campaign } from "@/components/referrals/types";

type Template = { name: string; language: string; category: string; body: string; variables: number };
type Draft = {
  id?: string; name: string; description: string; isActive: boolean; startsAt: string; endsAt: string;
  scopeType: "geral" | "produtos"; scopeCategories: string; scopeBrands: string; scopeProductCodes: string;
  referrerBenefitType: string; referrerBenefitValue: string; referrerBenefitDescription: string; referrerBenefitRules: string;
  referredBenefitType: string; referredBenefitValue: string; referredBenefitDescription: string; referredEligibleItems: string;
  minPurchaseAmount: string; requiredOrderStatus: "faturado" | "pedido"; validityDays: string; maxRewardsPerReferrer: string;
  blockSelfReferral: boolean; autoRelease: boolean; captureMode: "whatsapp" | "formulario"; welcomeMessage: string; template: string;
};

const EMPTY: Draft = {
  name: "", description: "", isActive: true, startsAt: "", endsAt: "", scopeType: "geral", scopeCategories: "", scopeBrands: "", scopeProductCodes: "",
  referrerBenefitType: "CREDITO_LOJA", referrerBenefitValue: "", referrerBenefitDescription: "", referrerBenefitRules: "",
  referredBenefitType: "BRINDE_OCULOS", referredBenefitValue: "", referredBenefitDescription: "", referredEligibleItems: "",
  minPurchaseAmount: "", requiredOrderStatus: "faturado", validityDays: "30", maxRewardsPerReferrer: "", blockSelfReferral: true, autoRelease: true,
  captureMode: "whatsapp", welcomeMessage: "", template: "",
};

const NEEDS_VALUE = ["PERCENTUAL_DESCONTO", "VALOR_FIXO", "CREDITO_LOJA", "VOUCHER"];
const splitList = (text: string) => [...new Set(text.split(/[,;\n]/).map((item) => item.trim()).filter(Boolean))];
const numberOrNull = (text: string) => (text.trim() === "" ? null : Number(text.replace(",", ".")));
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

function toDraft(campaign: Campaign): Draft {
  return {
    id: campaign.id, name: campaign.name, description: campaign.description, isActive: campaign.isActive, startsAt: day(campaign.startsAt), endsAt: day(campaign.endsAt),
    scopeType: campaign.scopeType, scopeCategories: campaign.scopeCategories.join(", "), scopeBrands: campaign.scopeBrands.join(", "), scopeProductCodes: campaign.scopeProductCodes.join(", "),
    referrerBenefitType: campaign.referrerBenefitType, referrerBenefitValue: campaign.referrerBenefitValue === null ? "" : String(Number(campaign.referrerBenefitValue)),
    referrerBenefitDescription: campaign.referrerBenefitDescription, referrerBenefitRules: campaign.referrerBenefitRules,
    referredBenefitType: campaign.referredBenefitType, referredBenefitValue: campaign.referredBenefitValue === null ? "" : String(Number(campaign.referredBenefitValue)),
    referredBenefitDescription: campaign.referredBenefitDescription, referredEligibleItems: campaign.referredEligibleItems,
    minPurchaseAmount: Number(campaign.minPurchaseAmount) ? String(Number(campaign.minPurchaseAmount)) : "", requiredOrderStatus: campaign.requiredOrderStatus,
    validityDays: String(campaign.validityDays), maxRewardsPerReferrer: campaign.maxRewardsPerReferrer ? String(campaign.maxRewardsPerReferrer) : "",
    blockSelfReferral: campaign.blockSelfReferral, autoRelease: campaign.autoRelease, captureMode: campaign.captureMode, welcomeMessage: campaign.welcomeMessage,
    template: campaign.notifyTemplateName && campaign.notifyTemplateLanguage ? `${campaign.notifyTemplateName}|${campaign.notifyTemplateLanguage}` : "",
  };
}

function toBody(draft: Draft) {
  const [notifyTemplateName, notifyTemplateLanguage] = draft.template ? draft.template.split("|") : [null, null];
  return {
    name: draft.name, description: draft.description, isActive: draft.isActive, startsAt: draft.startsAt || null, endsAt: draft.endsAt || null,
    scopeType: draft.scopeType, scopeCategories: draft.scopeType === "produtos" ? splitList(draft.scopeCategories) : [], scopeBrands: draft.scopeType === "produtos" ? splitList(draft.scopeBrands) : [],
    scopeProductCodes: draft.scopeType === "produtos" ? splitList(draft.scopeProductCodes) : [],
    referrerBenefitType: draft.referrerBenefitType, referrerBenefitValue: numberOrNull(draft.referrerBenefitValue), referrerBenefitDescription: draft.referrerBenefitDescription, referrerBenefitRules: draft.referrerBenefitRules,
    referredBenefitType: draft.referredBenefitType, referredBenefitValue: numberOrNull(draft.referredBenefitValue), referredBenefitDescription: draft.referredBenefitDescription, referredEligibleItems: draft.referredEligibleItems,
    minPurchaseAmount: numberOrNull(draft.minPurchaseAmount) ?? 0, requiredOrderStatus: draft.requiredOrderStatus, validityDays: Number(draft.validityDays) || 30,
    maxRewardsPerReferrer: numberOrNull(draft.maxRewardsPerReferrer), blockSelfReferral: draft.blockSelfReferral, autoRelease: draft.autoRelease,
    captureMode: draft.captureMode, welcomeMessage: draft.welcomeMessage, notifyTemplateName, notifyTemplateLanguage,
  };
}

const prizeOf = (campaign: Campaign, side: "referrer" | "referred") =>
  side === "referrer"
    ? benefitText(campaign.referrerBenefitType, campaign.referrerBenefitValue === null ? null : Number(campaign.referrerBenefitValue), campaign.referrerBenefitDescription)
    : benefitText(campaign.referredBenefitType, campaign.referredBenefitValue === null ? null : Number(campaign.referredBenefitValue), campaign.referredBenefitDescription);

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (value: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer" />
      <span className="min-w-0"><span className="font-medium">{label}</span>{hint && <span className="block text-xs text-slate-500 dark:text-slate-400">{hint}</span>}</span>
    </label>
  );
}

/** Lista de campanhas/regras e o assistente (dados, escopo, prêmios, critérios) para criar e editar. */
export function CampaignsTab({ campaigns, reload, startNew = false, onCreated }: { campaigns: Campaign[] | null; reload: () => Promise<unknown>; startNew?: boolean; onCreated?: () => void }) {
  const toast = useToast();
  const { can } = usePermissions();
  const { isDark } = useCrmTheme();
  const canEdit = can("indicacoes.regras");
  const [draft, setDraft] = useState<Draft | null>(() => (startNew ? { ...EMPTY } : null));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [removing, setRemoving] = useState<Campaign | null>(null);

  useEffect(() => {
    if (draft && !templates) api<Template[]>("/api/indicacoes/templates").then(setTemplates).catch(() => setTemplates([]));
  }, [draft, templates]);

  const patch = (changes: Partial<Draft>) => setDraft((current) => (current ? { ...current, ...changes } : current));

  const validateStep = (step: number) => {
    if (!draft) return false;
    let message = "";
    if (step === 1 && draft.name.trim().length < 3) message = "Dê um nome à campanha (mínimo 3 letras).";
    if (step === 1 && draft.startsAt && draft.endsAt && draft.endsAt < draft.startsAt) message = "O fim da vigência é antes do início.";
    if (step === 2 && draft.scopeType === "produtos" && !splitList(draft.scopeCategories).length && !splitList(draft.scopeBrands).length && !splitList(draft.scopeProductCodes).length) message = "Informe ao menos uma categoria, marca ou código de produto.";
    if (step === 3) {
      if (NEEDS_VALUE.includes(draft.referrerBenefitType) && !numberOrNull(draft.referrerBenefitValue)) message = "Informe o valor do prêmio do indicador.";
      else if (NEEDS_VALUE.includes(draft.referredBenefitType) && !numberOrNull(draft.referredBenefitValue)) message = "Informe o valor do prêmio do indicado.";
      else if ((draft.referrerBenefitType === "BRINDE_PRODUTO" && !draft.referrerBenefitDescription.trim()) || (draft.referredBenefitType === "BRINDE_OCULOS" && !draft.referredBenefitDescription.trim())) message = "Descreva o brinde (qual produto/óculos).";
    }
    setError(message);
    return !message;
  };

  const save = async () => {
    if (!draft) return;
    for (const step of [1, 2, 3]) if (!validateStep(step)) return;
    setSaving(true);
    try {
      await api(draft.id ? `/api/indicacoes/campaigns/${draft.id}` : "/api/indicacoes/campaigns", { method: draft.id ? "PUT" : "POST", body: JSON.stringify(toBody(draft)) });
      const ready = !draft.id && isLiveNow(draft);
      toast.success(draft.id ? "Campanha atualizada" : "Campanha criada", ready ? "Agora envie o link para os clientes que vão indicar." : undefined);
      setDraft(null);
      await reload();
      if (ready) onCreated?.();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (campaign: Campaign) => {
    try {
      await api(`/api/indicacoes/campaigns/${campaign.id}`, { method: "PUT", body: JSON.stringify(toBody({ ...toDraft(campaign), isActive: !campaign.isActive })) });
      toast.success(campaign.isActive ? "Campanha desligada" : "Campanha ativada");
      void reload();
    } catch (failure) {
      toast.error("Não foi possível alterar", (failure as Error).message);
    }
  };

  const remove = async (campaign: Campaign) => {
    try {
      const result = await fetch(`/api/indicacoes/campaigns/${campaign.id}`, { method: "DELETE" }).then((response) => response.json() as Promise<{ deactivated?: boolean }>);
      toast.success(result.deactivated ? "Campanha desligada (já tem links; o histórico fica)" : "Campanha apagada");
      setRemoving(null);
      void reload();
    } catch {
      toast.error("Não foi possível apagar");
    }
  };

  const templateOptions = [{ value: "", label: "Sem aviso automático" }, ...(templates ?? []).map((item) => ({ value: `${item.name}|${item.language}`, label: `${item.name} (${item.language}, ${item.variables} variável(is))` }))];
  const chosenTemplate = draft?.template ? templates?.find((item) => `${item.name}|${item.language}` === draft.template) : null;

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500 dark:text-slate-400">A campanha define os prêmios e quais compras valem.</p>
        {canEdit && <button type="button" onClick={() => { setError(""); setDraft({ ...EMPTY }); }} className={primaryButton}><Plus className="h-4 w-4" />Nova campanha</button>}
      </div>
      {!campaigns ? <div className="flex justify-center py-12"><LoadingSpinner label="Carregando..." size={28} /></div> : campaigns.length === 0 ? (
        <section className={`${cardClass} p-6`}><EmptyState icon={Gift} title="Nenhuma campanha de indicação" text={canEdit ? "Clique em Nova campanha e escolha o prêmio de quem indica e o do amigo que compra." : "Peça a um gestor para criar a primeira campanha."} /></section>
      ) : (
        <ul className="grid min-w-0 gap-3 lg:grid-cols-2">
          {campaigns.map((campaign) => (
            <li key={campaign.id} className={`${cardClass} min-w-0 space-y-3 p-4`}>
              <div className="flex min-w-0 items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-words text-sm font-bold text-[#051647] dark:text-white">{campaign.name}</p>
                  {campaign.description && <p className="break-words text-xs text-slate-500 dark:text-slate-400">{campaign.description}</p>}
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${campaign.isActive ? "bg-[#002187]/10 text-[#002187] dark:text-[#C4D600]" : "bg-slate-100 text-slate-500 dark:bg-white/10"}`}>{campaign.isActive ? "Ativa" : "Desligada"}</span>
              </div>
              <div className="grid gap-2 text-xs sm:grid-cols-2">
                <p className="min-w-0 break-words rounded-xl bg-slate-50 px-3 py-2 dark:bg-white/[0.04]"><span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">Quem indica ganha</span>{prizeOf(campaign, "referrer")}</p>
                <p className="min-w-0 break-words rounded-xl bg-slate-50 px-3 py-2 dark:bg-white/[0.04]"><span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">Quem compra ganha</span>{prizeOf(campaign, "referred")}</p>
              </div>
              <ul className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                <li className="flex min-w-0 items-start gap-1.5"><Package className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span className="min-w-0 break-words">{campaign.scopeType === "geral" ? "Qualquer compra" : `Só: ${[...campaign.scopeCategories, ...campaign.scopeBrands, ...campaign.scopeProductCodes].join(", ")}`}{Number(campaign.minPurchaseAmount) > 0 ? ` · mínimo ${brl(Number(campaign.minPurchaseAmount))}` : ""} · {campaign.requiredOrderStatus === "faturado" ? "pedido faturado" : "pedido lançado"}</span></li>
                <li className="flex min-w-0 items-start gap-1.5"><CalendarRange className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span className="min-w-0 break-words">{campaign.startsAt || campaign.endsAt ? `${fmtDate(campaign.startsAt)} a ${fmtDate(campaign.endsAt)}` : "Sem data de término"} · indicação vale {campaign.validityDays} dia(s)</span></li>
                <li className="flex min-w-0 items-start gap-1.5"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span className="min-w-0 break-words">{campaign.blockSelfReferral ? "Bloqueia autoindicação" : "Permite autoindicação"} · {campaign.maxRewardsPerReferrer ? `até ${campaign.maxRewardsPerReferrer} prêmio(s) por indicador` : "sem limite por indicador"} · {campaign.autoRelease ? "liberação automática" : "liberação manual"}</span></li>
              </ul>
              <p className="text-[11px] text-slate-500 dark:text-slate-400"><b>{campaign.links}</b> link(s) · <b>{campaign.clicks}</b> clique(s) · <b>{campaign.referrals}</b> indicação(ões)</p>
              {canEdit && (
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => { setError(""); setDraft(toDraft(campaign)); }} className={ghostButton}><Pencil className="h-3.5 w-3.5" />Editar</button>
                  <button type="button" onClick={() => void toggle(campaign)} className={ghostButton}><Power className="h-3.5 w-3.5" />{campaign.isActive ? "Desligar" : "Ativar"}</button>
                  <button type="button" onClick={() => setRemoving(campaign)} className={ghostButton}><Trash2 className="h-3.5 w-3.5" />Apagar</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {draft && (
        <EntityDialog titleId="ref-campaign" title={draft.id ? "Editar campanha de indicação" : "Nova campanha de indicação"} description="São 4 etapas rápidas. Dá para editar tudo depois." size="campaign-wizard" onClose={() => setDraft(null)}>
          {error && <p role="alert" className="mb-2 shrink-0 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-300">{error}</p>}
          <Stepper
            initialStep={1}
            onStepChange={() => setError("")}
            onFinalStepCompleted={() => void save()}
            validateStep={validateStep}
            backButtonText="Voltar"
            nextButtonText="Continuar"
            completeButtonText={saving ? "Salvando..." : "Salvar campanha"}
            indicator="numbers"
            orientation="horizontal"
            transition="slide"
            linear
            showFooter
            theme={isDark ? "dark" : "light"}
            accentColor={isDark ? "#C4D600" : "#002187"}
            frame={false}
            radius={16}
            width="100%"
            className="min-h-0 flex-1"
          >
            <Step title="Nome e datas" description="Como se chama e quando vale">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 sm:col-span-2"><span className={labelClass}>Nome da campanha</span><input value={draft.name} onChange={(event) => patch({ name: event.target.value })} placeholder="Ex.: Indique um amigo e ganhe" className={inputClass} /></label>
                <label className="block space-y-1 sm:col-span-2"><span className={labelClass}>Descrição (interna)</span><textarea value={draft.description} onChange={(event) => patch({ description: event.target.value })} rows={2} className={`${inputClass} h-auto py-2`} /></label>
                <label className="block space-y-1"><span className={labelClass}>Início (opcional)</span><input type="date" value={draft.startsAt} onChange={(event) => patch({ startsAt: event.target.value })} className={inputClass} /></label>
                <label className="block space-y-1"><span className={labelClass}>Fim (opcional)</span><input type="date" value={draft.endsAt} onChange={(event) => patch({ endsAt: event.target.value })} className={inputClass} /></label>
                <div className="space-y-1 sm:col-span-2">
                  <span className={labelClass}>Ao abrir o link</span>
                  <CustomSelect value={draft.captureMode} onChange={(value) => patch({ captureMode: value as Draft["captureMode"] })} options={[{ value: "whatsapp", label: "Abre o WhatsApp da loja direto (com o código)" }, { value: "formulario", label: "Pede nome e WhatsApp antes de abrir o WhatsApp" }]} />
                </div>
                <label className="block space-y-1 sm:col-span-2"><span className={labelClass}>Mensagem pré-preenchida (opcional; use {"{indicador}"} para o nome de quem indicou)</span><input value={draft.welcomeMessage} onChange={(event) => patch({ welcomeMessage: event.target.value })} placeholder="Olá! Vim pela indicação de {indicador} e quero meu presente." className={inputClass} /></label>
                <div className="sm:col-span-2"><Toggle checked={draft.isActive} onChange={(value) => patch({ isActive: value })} label="Campanha ativa" hint="Só campanhas ativas e dentro da vigência geram links e aceitam indicados." /></div>
              </div>
            </Step>
            <Step title="Compras" description="Quais compras valem">
              <div className="space-y-3">
                <div className="space-y-1">
                  <span className={labelClass}>Que compras valem</span>
                  <CustomSelect value={draft.scopeType} onChange={(value) => patch({ scopeType: value as Draft["scopeType"] })} options={[{ value: "geral", label: "Qualquer compra (indicação geral)" }, { value: "produtos", label: "Só produtos/categorias específicos" }]} />
                </div>
                {draft.scopeType === "produtos" && (
                  <>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Separe por vírgula. Basta um item da compra bater com categoria, marca ou código (como aparecem no VMSet). Só esses itens somam para o valor mínimo.</p>
                    <label className="block space-y-1"><span className={labelClass}>Categorias</span><input value={draft.scopeCategories} onChange={(event) => patch({ scopeCategories: event.target.value })} placeholder="Ex.: ARMACAO, OCULOS SOLAR, LENTE" className={inputClass} /></label>
                    <label className="block space-y-1"><span className={labelClass}>Marcas</span><input value={draft.scopeBrands} onChange={(event) => patch({ scopeBrands: event.target.value })} placeholder="Ex.: RAY-BAN, MIU MIU" className={inputClass} /></label>
                    <label className="block space-y-1"><span className={labelClass}>Códigos de produto</span><input value={draft.scopeProductCodes} onChange={(event) => patch({ scopeProductCodes: event.target.value })} placeholder="Ex.: RB4165, 123456" className={inputClass} /></label>
                  </>
                )}
              </div>
            </Step>
            <Step title="Prêmios" description="Quem indica e quem compra">
              <div className="grid gap-4 md:grid-cols-2">
                <fieldset className="min-w-0 space-y-2 rounded-2xl border border-slate-200 p-3 dark:border-white/10">
                  <legend className="px-1 text-xs font-bold text-[#051647] dark:text-white">O cliente que indica ganha</legend>
                  <CustomSelect value={draft.referrerBenefitType} onChange={(value) => patch({ referrerBenefitType: value })} options={REFERRER_BENEFITS.map((item) => ({ value: item, label: BENEFIT_LABELS[item] }))} />
                  {NEEDS_VALUE.includes(draft.referrerBenefitType) && <label className="block space-y-1"><span className={labelClass}>{draft.referrerBenefitType === "PERCENTUAL_DESCONTO" ? "Percentual (%)" : "Valor (R$)"}</span><input inputMode="decimal" value={draft.referrerBenefitValue} onChange={(event) => patch({ referrerBenefitValue: event.target.value.replace(/[^\d.,]/g, "") })} className={inputClass} /></label>}
                  <label className="block space-y-1"><span className={labelClass}>{draft.referrerBenefitType === "BRINDE_PRODUTO" ? "Qual brinde" : "Detalhe (opcional)"}</span><input value={draft.referrerBenefitDescription} onChange={(event) => patch({ referrerBenefitDescription: event.target.value })} placeholder={draft.referrerBenefitType === "BRINDE_PRODUTO" ? "Ex.: Kit limpeza de lentes" : "Ex.: na próxima compra"} className={inputClass} /></label>
                  <label className="block space-y-1"><span className={labelClass}>Regras de uso</span><textarea value={draft.referrerBenefitRules} onChange={(event) => patch({ referrerBenefitRules: event.target.value })} rows={2} placeholder="Ex.: válido por 90 dias, não cumulativo" className={`${inputClass} h-auto py-2`} /></label>
                </fieldset>
                <fieldset className="min-w-0 space-y-2 rounded-2xl border border-slate-200 p-3 dark:border-white/10">
                  <legend className="px-1 text-xs font-bold text-[#051647] dark:text-white">O amigo que compra ganha</legend>
                  <CustomSelect value={draft.referredBenefitType} onChange={(value) => patch({ referredBenefitType: value })} options={REFERRED_BENEFITS.map((item) => ({ value: item, label: BENEFIT_LABELS[item] }))} />
                  {NEEDS_VALUE.includes(draft.referredBenefitType) && <label className="block space-y-1"><span className={labelClass}>{draft.referredBenefitType === "PERCENTUAL_DESCONTO" ? "Percentual (%)" : "Valor (R$)"}</span><input inputMode="decimal" value={draft.referredBenefitValue} onChange={(event) => patch({ referredBenefitValue: event.target.value.replace(/[^\d.,]/g, "") })} className={inputClass} /></label>}
                  <label className="block space-y-1"><span className={labelClass}>{draft.referredBenefitType === "BRINDE_OCULOS" ? "Qual óculos" : "Detalhe (opcional)"}</span><input value={draft.referredBenefitDescription} onChange={(event) => patch({ referredBenefitDescription: event.target.value })} placeholder={draft.referredBenefitType === "BRINDE_OCULOS" ? "Ex.: Óculos de sol linha básica" : "Ex.: na primeira compra"} className={inputClass} /></label>
                  <label className="block space-y-1"><span className={labelClass}>Itens elegíveis</span><textarea value={draft.referredEligibleItems} onChange={(event) => patch({ referredEligibleItems: event.target.value })} rows={2} placeholder="Ex.: armações nacionais; não vale para lentes de contato" className={`${inputClass} h-auto py-2`} /></label>
                </fieldset>
              </div>
            </Step>
            <Step title="Regras" description="Valor mínimo, prazo e aviso">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1"><span className={labelClass}>Compra mínima do amigo (R$)</span><input inputMode="decimal" value={draft.minPurchaseAmount} onChange={(event) => patch({ minPurchaseAmount: event.target.value.replace(/[^\d.,]/g, "") })} placeholder="0 = qualquer valor" className={inputClass} /></label>
                <div className="space-y-1"><span className={labelClass}>Quando a compra passa a valer</span><CustomSelect value={draft.requiredOrderStatus} onChange={(value) => patch({ requiredOrderStatus: value as Draft["requiredOrderStatus"] })} options={[{ value: "faturado", label: "Pedido faturado (nota emitida)" }, { value: "pedido", label: "Pedido lançado" }]} /></div>
                <label className="block space-y-1"><span className={labelClass}>Prazo para o amigo comprar (dias)</span><input inputMode="numeric" value={draft.validityDays} onChange={(event) => patch({ validityDays: event.target.value.replace(/\D/g, "") })} className={inputClass} /></label>
                <label className="block space-y-1"><span className={labelClass}>Máximo de prêmios para quem indica (vazio = sem limite)</span><input inputMode="numeric" value={draft.maxRewardsPerReferrer} onChange={(event) => patch({ maxRewardsPerReferrer: event.target.value.replace(/\D/g, "") })} className={inputClass} /></label>
                <div className="sm:col-span-2"><Toggle checked={draft.blockSelfReferral} onChange={(value) => patch({ blockSelfReferral: value })} label="Não deixar o cliente indicar a si mesmo" hint="Se o telefone ou CPF for o mesmo de quem indicou, não gera prêmio." /></div>
                <div className="sm:col-span-2"><Toggle checked={draft.autoRelease} onChange={(value) => patch({ autoRelease: value })} label="Liberar prêmios automaticamente" hint="Desligado: a compra validada espera alguém clicar em Liberar prêmios." /></div>
                <div className="space-y-1 sm:col-span-2">
                  <span className={labelClass}>Avisar no WhatsApp quem indicou quando o prêmio sair (modelo aprovado na Meta)</span>
                  {!templates ? <LoadingSpinner label="Carregando modelos..." size={20} /> : <CustomSelect value={draft.template} onChange={(value) => patch({ template: value })} options={templateOptions} />}
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Variáveis enviadas na ordem: {NOTIFY_PARAMS.map((item, index) => `{{${index + 1}}} ${item}`).join(", ")}. O envio respeita o opt-out do cliente.</p>
                  {chosenTemplate && <p className="whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-2 text-[11px] text-slate-600 dark:bg-white/[0.04] dark:text-slate-300">{chosenTemplate.body}</p>}
                </div>
              </div>
            </Step>
          </Stepper>
        </EntityDialog>
      )}

      {removing && <ConfirmDialog title="Apagar campanha?" description={removing.links > 0 ? "Esta campanha já tem links: ela será desligada e o histórico fica guardado." : "A campanha ainda não tem links e será apagada."} confirmLabel={removing.links > 0 ? "Desligar" : "Apagar"} variant="destructive" onConfirm={() => remove(removing)} onClose={() => setRemoving(null)} />}
    </div>
  );
}
