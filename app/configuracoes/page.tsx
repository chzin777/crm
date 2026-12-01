"use client";

import { DEFAULT_ATTENDANT_FALLBACK } from "@/lib/attendant-variables";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { WhatsAppSettings } from "@/components/WhatsAppSettings";
import { Bell, CheckCircle2, Clock3, DollarSign, MessageSquareText, Save, TrendingUp, Users } from "lucide-react";
import { QuickRepliesPanel } from "@/components/chat/QuickRepliesPanel";
import { ChatSettingsLoader } from "@/components/chat/ChatSettingsLoader";
import { OperatingHoursPanel } from "@/components/chat/OperatingHoursPanel";
import { useCrmData } from "@/hooks/useCrmData";
import { usePermissions } from "@/hooks/usePermissions";
import { useToast } from "@/components/ToastProvider";
import { FormSelect } from "@/components/FormSelect";
import { INACTIVITY_UNIT_LABELS, MIN_INACTIVITY_SECONDS, resolveInactivitySeconds, splitInactivitySeconds, toInactivitySeconds, type InactivityUnit } from "@/lib/chat/presence-status";

const INACTIVITY_UNITS = Object.keys(INACTIVITY_UNIT_LABELS) as InactivityUnit[];

interface PipelineRules {
  posVenda: { minCompras: number; maxDiasDesdeUltimaCompra: number };
  recompra: { minCompras: number; minTotalGasto: number; maxDiasDesdeUltimaCompra: number };
  reativacao: { minDiasInativo: number; minComprasHistoricas: number };
}

interface CrmSettings {
  npsServiceDelay: string;
  npsProductDelay: string;
  inactiveCustomerDays: string;
  notifyNewContacts: boolean;
  notifyCampaigns: boolean;
  notifyLowNps: boolean;
  pipelineAutoSyncEnabled: boolean;
  pipelineMaxCardsPerStage: number;
  pipelineRules: PipelineRules;
  // Custos da Meta por mensagem de modelo entregue (R$) e janela de atribuição de vendas (dias).
  metaCustoMarketing?: string;
  metaCustoUtilidade?: string;
  janelaConversaoDias?: string;
  // Atendimento: antigo limite em minutos (lido só enquanto o novo, em segundos, não foi salvo) e assinatura.
  operatorAutoAwayMinutes?: string;
  /** Segundos sem interação até o operador ir para Offline automático (0 desliga; 10 s a 24 h). */
  operatorInactivitySeconds?: number;
  /** Como o admin digitou (valor + unidade), para reabrir o formulário igual. */
  operatorInactivityValue?: string;
  operatorInactivityUnit?: InactivityUnit;
  signMessagesWithName?: boolean;
  /** Substitui {{nome_atendente}}/{{primeiro_nome_atendente}} em disparos para contato sem operador. */
  attendantFallbackName?: string;
  }

const defaultSettings: CrmSettings = {
    npsServiceDelay: "30",
  npsProductDelay: "30",
  inactiveCustomerDays: "180",
  notifyNewContacts: true,
  notifyCampaigns: true,
  notifyLowNps: true,
  pipelineAutoSyncEnabled: true,
  pipelineMaxCardsPerStage: 200,
  pipelineRules: {
    posVenda: { minCompras: 1, maxDiasDesdeUltimaCompra: 30 },
    recompra: { minCompras: 2, minTotalGasto: 100, maxDiasDesdeUltimaCompra: 90 },
    reativacao: { minDiasInativo: 180, minComprasHistoricas: 1 },
  },
  metaCustoMarketing: "0.34",
  metaCustoUtilidade: "0.04",
  janelaConversaoDias: "7",
  operatorAutoAwayMinutes: "15",
  signMessagesWithName: false,
};

function SettingsCard({ title, description, icon: Icon, children }: {
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#07194f] sm:p-6">
      <div className="mb-5 flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#C4D600]/20 text-[#051647] dark:bg-[#C4D600]/15 dark:text-[#C4D600]"><Icon className="h-4 w-4" /></span>
        <div><h2 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h2><p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{description}</p></div>
      </div>
      {children}
    </section>
  );
}

function SettingsTextField({ label, value, onChange, type = "text", placeholder }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
}) {
  return (
    <label className="block space-y-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
      {label}
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        min={type === "number" ? "1" : undefined}
        step={type === "number" ? "1" : undefined}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]"
      />
    </label>
  );
}

function SettingsToggle({ label, description, checked, onChange }: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-2">
      <span><span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">{label}</span><span className="mt-0.5 block text-[10px] text-slate-400">{description}</span></span>
      <span className="relative inline-flex h-6 w-11 shrink-0 items-center">
        <input
          type="checkbox"
          role="switch"
          aria-label={label}
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          className="peer sr-only"
        />
        <span className="pointer-events-none absolute inset-0 rounded-full bg-slate-300 transition-colors peer-checked:bg-[#C4D600] peer-focus-visible:ring-2 peer-focus-visible:ring-[#002187] peer-focus-visible:ring-offset-2 dark:bg-slate-600 dark:peer-checked:bg-[#C4D600] dark:peer-focus-visible:ring-[#C4D600] dark:peer-focus-visible:ring-offset-[#07194f]" />
        <span className="pointer-events-none absolute left-1 h-4 w-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-5" />
      </span>
    </label>
  );
}

export default function ConfiguracoesPage() {
  const toast = useToast();
  const canConfigurePresence = usePermissions().can("presenca.configurar");
  const { data: settings, setData: setSettings, isLoading: settingsLoading, isSaving: settingsSaving, error: settingsError, saveData: saveSettingsToDatabase } = useCrmData<CrmSettings>("settings", defaultSettings, { autoSave: false });
  const [saveMessage, setSaveMessage] = useState("");
  const [loadError, setLoadError] = useState("");
  const [hasChanges, setHasChanges] = useState(false);
  const initialSettingsRef = useRef<CrmSettings | null>(null);

  useEffect(() => {
    if (!settingsLoading && !initialSettingsRef.current) {
      initialSettingsRef.current = JSON.parse(JSON.stringify(settings));
    }
  }, [settingsLoading, settings]);

  useEffect(() => {
    if (initialSettingsRef.current) {
      const changed = JSON.stringify(settings) !== JSON.stringify(initialSettingsRef.current);
      setHasChanges(changed);
    }
  }, [settings]);

  const updateSetting = <K extends keyof CrmSettings>(key: K, value: CrmSettings[K]) => {
    setSettings((current) => ({ ...current, [key]: value }));
    setSaveMessage("");
  };

  // Tempo de inatividade: valor + unidade como o admin digitou; sem isso, o valor salvo (ou o antigo em minutos).
  const savedInactivity = splitInactivitySeconds(resolveInactivitySeconds(settings));
  const inactivityValue = settings.operatorInactivityValue ?? String(savedInactivity.value);
  const inactivityUnit = settings.operatorInactivityUnit ?? savedInactivity.unit;

  const saveSettings = async () => {
    const numericValues = [
      settings.npsServiceDelay,
      settings.npsProductDelay,
      settings.inactiveCustomerDays,
    ];
    if (numericValues.some((value) => !Number.isInteger(Number(value)) || Number(value) < 1)) {
      setSaveMessage("");
      setLoadError("Os intervalos devem ser números inteiros maiores que zero.");
      return;
    }
    const prices = [settings.metaCustoMarketing, settings.metaCustoUtilidade].filter((value) => value !== undefined && value !== "");
    if (prices.some((value) => !(Number(String(value).replace(",", ".")) >= 0))) {
      setSaveMessage("");
      setLoadError("Os custos da Meta devem ser valores em reais, como 0,34.");
      return;
    }
    if (settings.janelaConversaoDias && !(Number.isInteger(Number(settings.janelaConversaoDias)) && Number(settings.janelaConversaoDias) >= 1)) {
      setSaveMessage("");
      setLoadError("A janela de conversão deve ser um número inteiro de dias maior que zero.");
      return;
    }
    const inactivitySeconds = toInactivitySeconds(inactivityValue, inactivityUnit);
    if (inactivitySeconds === null) {
      setSaveMessage("");
      setLoadError(`O tempo de inatividade deve ficar entre ${MIN_INACTIVITY_SECONDS} segundos e 24 horas (0 desativa).`);
      return;
    }
    setLoadError("");
    setSaveMessage("");
    try {
      await saveSettingsToDatabase({ ...settings, operatorInactivitySeconds: inactivitySeconds, operatorInactivityValue: inactivityValue, operatorInactivityUnit: inactivityUnit });
      setSaveMessage("Configurações salvas com sucesso.");
      toast.success("Configurações salvas", "As alterações foram aplicadas.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Não foi possível salvar as configurações.";
      setLoadError(message);
      toast.error("Erro ao salvar configurações", message);
    }
  };

  if (settingsLoading) {
    return <LoadingSpinner fullScreen label="Carregando configurações..." size={96} />;
  }

  return (
    <div>
      <div>

        <main className="mx-auto w-full max-w-5xl space-y-6 p-6 sm:p-8">
          {settingsLoading && <LoadingSpinner label="Carregando configurações do banco..." />}
          {settingsError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{settingsError}</p>}
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Configurações do CRM</h1>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Gerencie os dados da loja, automações, notificações e canais de atendimento.</p>
            </div>
            <span className="text-[10px] text-slate-400">Salve as alterações para aplicá-las.</span>
          </div>

          {loadError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{loadError}</p>}

          <SettingsCard title="Automações e pesquisas NPS" description="Defina os intervalos para pesquisas e regras usadas pela base de clientes." icon={Clock3}>
            <div className="grid gap-4 sm:grid-cols-3">
              <SettingsTextField label="Enviar NPS de atendimento após (minutos)" value={settings.npsServiceDelay} type="number" onChange={(value) => updateSetting("npsServiceDelay", value)} />
              <SettingsTextField label="Enviar pesquisa de produto após (dias)" value={settings.npsProductDelay} type="number" onChange={(value) => updateSetting("npsProductDelay", value)} />
              <SettingsTextField label="Considerar cliente inativo após (dias)" value={settings.inactiveCustomerDays} type="number" onChange={(value) => updateSetting("inactiveCustomerDays", value)} />
            </div>
          </SettingsCard>

          <SettingsCard title="Notificações" description="Escolha quais eventos devem chamar sua atenção no CRM." icon={Bell}>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              <SettingsToggle label="Novos contatos" description="Avisar quando um contato for adicionado à base." checked={Boolean(settings.notifyNewContacts)} onChange={(checked) => updateSetting("notifyNewContacts", checked)} />
              <SettingsToggle label="Campanhas" description="Avisar sobre mudanças de status e campanhas concluídas." checked={Boolean(settings.notifyCampaigns)} onChange={(checked) => updateSetting("notifyCampaigns", checked)} />
              <SettingsToggle label="Avaliações NPS baixas" description="Avisar quando uma pesquisa receber nota detratora (0 a 6)." checked={Boolean(settings.notifyLowNps)} onChange={(checked) => updateSetting("notifyLowNps", checked)} />
            </div>
          </SettingsCard>

          <SettingsCard title="Automação do Pipeline" description="Controle geral da sincronização automática de contatos nas etapas das pipelines." icon={TrendingUp}>
            <div className="space-y-4">
              <SettingsToggle
                label="Habilitar sincronização automática"
                description="Quando desativado, o botão 'Sincronizar contatos' na página de Pipelines retornará erro."
                checked={settings.pipelineAutoSyncEnabled ?? true}
                onChange={(checked) => updateSetting("pipelineAutoSyncEnabled", checked)}
              />
              <SettingsTextField label="Limite de cards por etapa" value={String(settings.pipelineMaxCardsPerStage)} type="number" onChange={(value) => updateSetting("pipelineMaxCardsPerStage", Number(value))} />
              <p className="text-xs text-slate-500 dark:text-slate-400">As regras de cada etapa (filtros, posição, prazo e nome) são editadas na página Pipelines, pelo ícone de lápis no cabeçalho de cada etapa.</p>
            </div>
          </SettingsCard>

          <SettingsCard title="Atendimento dos operadores" description="Presença no /chat e como as mensagens do atendente chegam ao cliente no WhatsApp." icon={Users}>
            <div className="grid gap-4 sm:grid-cols-2">
              {/* Sem a ação "Configurar presença" (/permissoes) o campo fica só para leitura; o servidor também bloqueia. */}
              <fieldset disabled={!canConfigurePresence} title={canConfigurePresence ? undefined : "Sem permissão: Configurar presença"} className="grid min-w-0 grid-cols-[minmax(0,1fr)_8.5rem] items-end gap-2 disabled:opacity-60">
                <SettingsTextField label="Tempo de inatividade até ficar Offline" value={inactivityValue} type="number" onChange={(value) => { updateSetting("operatorInactivityValue", value); updateSetting("operatorInactivityUnit", inactivityUnit); }} />
                <FormSelect label="Unidade" value={INACTIVITY_UNIT_LABELS[inactivityUnit]} options={INACTIVITY_UNITS.map((unit) => INACTIVITY_UNIT_LABELS[unit])} onChange={(label) => { updateSetting("operatorInactivityUnit", INACTIVITY_UNITS.find((unit) => INACTIVITY_UNIT_LABELS[unit] === label) ?? "minutes"); updateSetting("operatorInactivityValue", inactivityValue); }} />
              </fieldset>
              <SettingsToggle label="Assinar mensagens com o nome do atendente" description="Envia como *Nome do Atendente:* em negrito na primeira linha (não vale para notas internas, modelos e mídias)." checked={Boolean(settings.signMessagesWithName)} onChange={(checked) => updateSetting("signMessagesWithName", checked)} />
              <SettingsTextField label="Nome usado quando o contato ainda não tem atendente" value={settings.attendantFallbackName ?? ""} placeholder={DEFAULT_ATTENDANT_FALLBACK} onChange={(value) => updateSetting("attendantFallbackName", value)} />
            </div>
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">As variáveis {"{{nome_atendente}}"} e {"{{primeiro_nome_atendente}}"} usam o operador da conversa; em campanhas e envios em massa para contatos sem operador atribuído, usam este nome (em branco: {DEFAULT_ATTENDANT_FALLBACK}).</p>
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Operador Online sem cliques, digitação ou troca de página por esse tempo (ou com o CRM fechado) vai para Offline e para de receber novos atendimentos; ao voltar a usar o CRM, retorna a Online. Quem escolheu Ausente ou Offline manualmente continua assim até mudar. Mínimo de {MIN_INACTIVITY_SECONDS} segundos; use 0 para desativar.</p>
          </SettingsCard>

          {/* Antes em /filas > Horário de atendimento: mesmas regras salvas (geral e por fila), com o próprio botão de salvar. */}
          <SettingsCard title="Horário de atendimento" description="Dias e horários em que a equipe atende (geral ou por fila) e a mensagem enviada fora do expediente." icon={Clock3}>
            <ChatSettingsLoader>
              {({ queues }) => <OperatingHoursPanel queues={queues} />}
            </ChatSettingsLoader>
          </SettingsCard>

          <SettingsCard title="Custos e conversão das campanhas" description="Preço que a Meta cobra por mensagem de modelo entregue no Brasil (R$) e prazo para atribuir uma venda do ERP à campanha." icon={DollarSign}>
            <div className="grid gap-4 sm:grid-cols-3">
              <SettingsTextField label="Modelo de marketing (R$ por mensagem)" value={settings.metaCustoMarketing ?? "0.34"} placeholder="0.34" onChange={(value) => updateSetting("metaCustoMarketing", value)} />
              <SettingsTextField label="Modelo de utilidade (R$ por mensagem)" value={settings.metaCustoUtilidade ?? "0.04"} placeholder="0.04" onChange={(value) => updateSetting("metaCustoUtilidade", value)} />
              <SettingsTextField label="Janela de conversão (dias após o envio)" value={settings.janelaConversaoDias ?? "7"} type="number" onChange={(value) => updateSetting("janelaConversaoDias", value)} />
            </div>
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Mensagens livres, dentro da janela de 24h de atendimento, não são cobradas pela Meta.</p>
          </SettingsCard>

          <SettingsCard title="Respostas Rápidas" description="Textos padrão do atendimento usados no /chat (botão de respostas rápidas ou / e o atalho). Também ficam em Vendas › Respostas Rápidas." icon={MessageSquareText}>
            <QuickRepliesPanel />
          </SettingsCard>

          <WhatsAppSettings />

          <footer className="border-t border-slate-200 pt-4 dark:border-slate-800">
            <div aria-live="polite" className="text-xs">
              {saveMessage && <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="h-4 w-4" />{saveMessage}</span>}
            </div>
          </footer>
        </main>
      </div>

      {/* Floating save bar — Discord style */}
      <div
        className={[
          "fixed inset-x-0 bottom-0 z-50 flex items-center justify-between gap-4 border-t border-slate-200 bg-white/95 px-6 py-3 shadow-[0_-4px_20px_rgba(0,0,0,0.08)] backdrop-blur-sm transition-all duration-300 dark:border-slate-700 dark:bg-slate-900/95",
          hasChanges ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-full opacity-0",
        ].join(" ")}
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Você tem alterações não salvas
        </p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              if (initialSettingsRef.current) {
                setSettings(JSON.parse(JSON.stringify(initialSettingsRef.current)));
                setHasChanges(false);
              }
            }}
            className="inline-flex h-9 items-center rounded-lg px-4 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer hover:cursor-pointer"
          >
            Descartar
          </button>
          <button
            type="button"
            onClick={saveSettings}
            disabled={settingsSaving}
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#C4D600] px-5 text-sm font-bold text-[#051647] shadow-sm transition-all hover:brightness-105 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer hover:cursor-pointer"
          >
            <Save className="h-4 w-4" />
            {settingsSaving ? "Salvando..." : "Salvar alterações"}
          </button>
        </div>
      </div>
    </div>
  );
}
