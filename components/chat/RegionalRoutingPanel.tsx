"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, BadgeCheck, Hash, MapPin, Megaphone, Phone, Save, Users, UserRoundCheck } from "lucide-react";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useToast } from "@/components/ToastProvider";
import { SwitchRow } from "@/components/chat/MenuFormParts";
import type { RegionalRoutingSettings } from "@/lib/chat/regional-routing";

type QueueOption = { id: string; name: string };
type Availability = { name: string | null; active: boolean; members: number; online: number };
type Form = Omit<RegionalRoutingSettings, "ddds" | "adIds" | "adKeywords" | "cepFrom" | "cepTo"> & { ddds: string; adIds: string; adKeywords: string; cepFrom: string; cepTo: string };

const field = "h-10 w-full min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]";
const area = "min-h-24 w-full min-w-0 resize-y rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]";
const labelClass = "mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300";
const cepMask = (digits: string) => (digits.length === 8 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits);
const lines = (value: string) => value.split(/[\n,;]+/).map((item) => item.trim()).filter(Boolean);

const toForm = (settings: RegionalRoutingSettings): Form => ({
  ...settings,
  ddds: settings.ddds.join(", "),
  cepFrom: cepMask(settings.cepFrom),
  cepTo: cepMask(settings.cepTo),
  adIds: settings.adIds.join("\n"),
  adKeywords: settings.adKeywords.join(", "),
});

const CASCADE = [
  { icon: UserRoundCheck, title: "Cliente recorrente", text: "Loja da última compra no VMSet ou loja do cadastro. Comprou em loja de outro estado: não vai para o TO." },
  { icon: Megaphone, title: "Lead de anúncio", text: "Id do anúncio (Click-to-WhatsApp) da lista abaixo, ou título/texto/link do anúncio e mensagem pronta citando o TO." },
  { icon: MapPin, title: "Cadastro e CEP", text: "UF TO, cidade do Tocantins ou CEP entre o início e o fim da faixa." },
  { icon: Phone, title: "DDD", text: "Telefone com DDD 63 como desempate final." },
];

/** Roteamento de clientes do Tocantins para a fila Vendas Tocantins (/filas › Roteamento por região). */
export function RegionalRoutingPanel({ queues }: { queues: QueueOption[] }) {
  const toast = useToast();
  const [form, setForm] = useState<Form | null>(null);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch("/api/chat/regional-routing", { cache: "no-store" }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as { data?: RegionalRoutingSettings; queue?: Availability; error?: string } | null;
    if (!response?.ok || !body?.data) {
      setError(body?.error ?? "Não foi possível carregar o roteamento.");
      return;
    }
    setForm(toForm(body.data));
    setAvailability(body.queue ?? null);
    setError("");
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial da configuração (setState só depois do fetch)
    void load();
  }, [load]);

  const save = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const response = await fetch("/api/chat/regional-routing", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: form.enabled,
          botTriage: form.botTriage,
          fallbackWhenOffline: form.fallbackWhenOffline,
          queueId: form.queueId,
          ddds: lines(form.ddds).map((item) => item.replace(/\D/g, "")),
          cepFrom: form.cepFrom,
          cepTo: form.cepTo,
          adIds: lines(form.adIds),
          adKeywords: lines(form.adKeywords),
        }),
      });
      const body = (await response.json().catch(() => null)) as { data?: RegionalRoutingSettings; queue?: Availability; error?: string } | null;
      if (!response.ok || !body?.data) throw new Error(body?.error ?? "Não foi possível salvar.");
      setForm(toForm(body.data));
      setAvailability(body.queue ?? null);
      toast.success("Roteamento salvo");
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : "Não foi possível salvar.");
    } finally {
      setSaving(false);
    }
  };

  if (error) return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</p>;
  if (!form) return <div className="flex h-48 items-center justify-center"><LoadingSpinner label="Carregando roteamento..." /></div>;

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((current) => (current ? { ...current, [key]: value } : current));
  const queueName = queues.find((queue) => queue.id === form.queueId)?.name ?? availability?.name ?? "Vendas Tocantins";
  const ready = availability && availability.active && availability.members > 0;

  return (
    <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-4">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-[#07194f]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white"><MapPin className="h-4 w-4 shrink-0 text-[#002187] dark:text-[#C4D600]" />Tocantins <span className="font-normal text-slate-400">→</span> <span className="break-words">{queueName}</span></h2>
              <p className="mt-1 break-words text-xs text-slate-500 dark:text-slate-400">Clientes do TO que chegam pelo WhatsApp entram na fila da região, com a etiqueta Tocantins e o motivo anotado na conversa.</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300"><Users className="h-3 w-3" />{availability?.members ?? 0} vinculado{availability?.members === 1 ? "" : "s"}</span>
              <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${availability?.online ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"}`}><BadgeCheck className="h-3 w-3" />{availability?.online ?? 0} online</span>
            </div>
          </div>
          {!ready && (
            <p role="status" className="mt-3 flex items-start gap-2 rounded-lg bg-[#F7915E]/10 p-2.5 text-xs text-[#9a3d12] dark:text-[#F7915E]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 break-words">A fila ainda não tem atendentes vinculados (aba Equipe ou cartão da fila). Até lá, as conversas do TO seguem na fila normal com a etiqueta Tocantins: nada fica parado.</span>
            </p>
          )}
          <div className="mt-4 space-y-2">
            <SwitchRow title="Roteamento por região ligado" description="Identifica o cliente do TO na chegada da conversa e no transbordo da IA ou do menu." checked={form.enabled} onChange={(value) => set("enabled", value)} />
            <SwitchRow title="Triagem pela IA" description="Sem sinal no cadastro, compras, anúncio ou DDD, a IA pergunta a cidade uma vez. Desligada: nenhuma pergunta extra, valem só as regras." checked={form.botTriage} onChange={(value) => set("botTriage", value)} />
            <SwitchRow title="Ninguém online: usar a fila normal" description="Sem atendente Online na fila do TO, a conversa vai para a fila normal (com a etiqueta). Desligado, espera na fila do TO." checked={form.fallbackWhenOffline} onChange={(value) => set("fallbackWhenOffline", value)} />
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-[#07194f]">
          <h3 className="text-xs font-bold text-slate-900 dark:text-white">Regras</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="region-queue" className={labelClass}>Fila de destino</label>
              <select id="region-queue" value={form.queueId} onChange={(event) => set("queueId", event.target.value)} className={`${field} cursor-pointer`}>
                {!queues.some((queue) => queue.id === form.queueId) && <option value={form.queueId}>{queueName}</option>}
                {queues.map((queue) => <option key={queue.id} value={queue.id}>{queue.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="region-ddd" className={labelClass}>DDDs</label>
              <input id="region-ddd" value={form.ddds} onChange={(event) => set("ddds", event.target.value)} placeholder="63" inputMode="numeric" className={field} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="min-w-0"><label htmlFor="region-cep-from" className={labelClass}>CEP de</label><input id="region-cep-from" value={form.cepFrom} onChange={(event) => set("cepFrom", event.target.value)} inputMode="numeric" className={field} /></div>
              <div className="min-w-0"><label htmlFor="region-cep-to" className={labelClass}>CEP até</label><input id="region-cep-to" value={form.cepTo} onChange={(event) => set("cepTo", event.target.value)} inputMode="numeric" className={field} /></div>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="region-ads" className={labelClass}>Ids de anúncios do TO (um por linha)</label>
              <textarea id="region-ads" value={form.adIds} onChange={(event) => set("adIds", event.target.value)} placeholder="Id do anúncio no Gerenciador de Anúncios (Click-to-WhatsApp)" className={area} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="region-keywords" className={labelClass}>Palavras do anúncio que indicam o TO (separe por vírgula)</label>
              <textarea id="region-keywords" value={form.adKeywords} onChange={(event) => set("adKeywords", event.target.value)} className={area} />
            </div>
          </div>
          <div className="mt-4 flex justify-end">
            <button type="button" disabled={saving} onClick={() => void save()} className="inline-flex h-10 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg bg-[#051647] px-4 text-sm font-semibold text-white hover:bg-[#002187] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#C4D600] dark:text-[#051647]">
              <Save className="h-4 w-4" />{saving ? "Salvando..." : "Salvar"}
            </button>
          </div>
        </section>
      </div>

      <aside className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-[#07194f]">
        <h3 className="text-xs font-bold text-slate-900 dark:text-white">Ordem de decisão</h3>
        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">O primeiro sinal que decide vale; os seguintes não são consultados.</p>
        <ol className="mt-3 space-y-3">
          {CASCADE.map((step, index) => {
            const Icon = step.icon;
            return (
              <li key={step.title} className="flex min-w-0 gap-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#C4D600]/20 text-[#051647] dark:bg-[#C4D600]/15 dark:text-[#C4D600]"><Icon className="h-4 w-4" /></span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white"><Hash className="h-3 w-3 text-slate-400" />{index + 1}. {step.title}</span>
                  <span className="mt-0.5 block break-words text-[11px] text-slate-500 dark:text-slate-400">{step.text}</span>
                </span>
              </li>
            );
          })}
        </ol>
        <p className="mt-4 break-words rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">No transbordo da IA ou do menu, Vendas e Atendimento Geral viram a fila do TO; Financeiro, Pós-venda, Laboratório e pedido de pessoa pelo nome seguem como escolhidos.</p>
      </aside>
    </div>
  );
}
