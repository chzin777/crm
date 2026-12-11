"use client";

import { useEffect, useState } from "react";
import { BadgeCheck, Clock3, Hourglass, Loader2, MessageCircle, Plus, Send, Trash2, TriangleAlert } from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import { WhatsAppBubble } from "@/components/WhatsAppBubble";
import { useToast } from "@/components/ToastProvider";
import { Field, inputClass, Skel } from "@/components/inteligencia/kit";

type Settings = { enabled: boolean; hour: number; phones: string[]; lastRun?: { day: string; at: string; sent: number; failed: { phone: string; error: string }[] } | null };
type State = { settings: Settings; template: { status: string | null; rejectedReason?: string; error?: string }; preview: { day: string; params: string[]; text: string } | null };

const STATUS: Record<string, { label: string; tone: string; icon: typeof BadgeCheck }> = {
  APPROVED: { label: "Modelo aprovado pela Meta", tone: "bg-emerald-50 text-emerald-700 ring-emerald-200", icon: BadgeCheck },
  PENDING: { label: "Modelo em análise na Meta", tone: "bg-amber-50 text-amber-700 ring-amber-200", icon: Hourglass },
  REJECTED: { label: "Modelo rejeitado pela Meta", tone: "bg-rose-50 text-rose-700 ring-rose-200", icon: TriangleAlert },
};

const formatPhone = (p: string) => (p.length >= 12 ? `+${p.slice(0, 2)} (${p.slice(2, 4)}) ${p.slice(4, -4)}-${p.slice(-4)}` : p);

/** Resumo diário da rede no WhatsApp: números, horário, prévia e teste. */
export function SummaryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <Body onClose={onClose} />;
}

function Body({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [hour, setHour] = useState(8);
  const [phones, setPhones] = useState<string[]>([""]);
  const [busy, setBusy] = useState<"salvar" | "modelo" | "teste" | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/inteligencia/resumo-whatsapp", { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? "Falha ao carregar");
        if (!alive) return;
        setState(body);
        setEnabled(body.settings.enabled);
        setHour(body.settings.hour);
        setPhones(body.settings.phones.length ? body.settings.phones.map(formatPhone) : [""]);
      })
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : "Falha ao carregar"));
    return () => {
      alive = false;
    };
  }, []);

  const call = async (kind: "salvar" | "modelo" | "teste") => {
    setBusy(kind);
    try {
      const res =
        kind === "salvar"
          ? await fetch("/api/inteligencia/resumo-whatsapp", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled, hour, phones }) })
          : await fetch(`/api/inteligencia/resumo-whatsapp?acao=${kind}`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "Falha");
      if (kind === "salvar") {
        setState((s) => (s ? { ...s, settings: body.settings } : s));
        setPhones(body.settings.phones.length ? body.settings.phones.map(formatPhone) : [""]);
        toast.success(enabled ? `Resumo diário ligado: todo dia às ${hour}h.` : "Configuração salva.");
      } else if (kind === "modelo") {
        setState((s) => (s ? { ...s, template: { status: body.template.status } } : s));
        toast.success("Modelo enviado para aprovação da Meta.", "A análise costuma levar de minutos a algumas horas.");
      } else {
        if (body.failed?.length) toast.error(`${body.sent} enviado(s), ${body.failed.length} com falha.`, body.failed[0].error);
        else toast.success(`Resumo enviado para ${body.sent} número(s).`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha");
    } finally {
      setBusy(null);
    }
  };

  const template = state?.template;
  const status = template?.status ? STATUS[template.status] : null;
  const approved = template?.status === "APPROVED";

  return (
    <EntityDialog titleId="intel-resumo" title="Resumo diário no WhatsApp" description="Todo dia, os números principais de ontem e do mês chegam no WhatsApp com o link do painel." onClose={onClose} size="center">
      {error && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {!state && !error && (
        <div className="space-y-3">
          <Skel className="h-10" />
          <Skel className="h-48" />
        </div>
      )}
      {state && (
        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-4">
            <div className={`flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-xs ring-1 ring-inset ${status?.tone ?? "bg-slate-50 text-slate-700 ring-slate-200"}`}>
              {status ? <status.icon className="mt-px h-4 w-4 shrink-0" /> : <MessageCircle className="mt-px h-4 w-4 shrink-0" />}
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{status?.label ?? (template?.error ? "Não foi possível consultar a Meta" : "Modelo ainda não criado")}</p>
                <p className="mt-0.5 opacity-80">
                  {approved
                    ? "Pronto para enviar."
                    : template?.status === "PENDING"
                      ? "Assim que a Meta aprovar, o envio automático começa no horário escolhido."
                      : template?.rejectedReason
                        ? `Motivo: ${template.rejectedReason}.`
                        : template?.error ?? "Mensagens fora da conversa precisam de um modelo aprovado pela Meta."}
                </p>
                {(!template?.status || template.status === "REJECTED") && !template?.error && (
                  <button type="button" onClick={() => call("modelo")} disabled={busy !== null} className="mt-2 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#051647] px-3 text-xs font-semibold text-white disabled:opacity-60">
                    {busy === "modelo" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                    Enviar modelo para aprovação
                  </button>
                )}
              </div>
            </div>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-slate-200 px-4 py-3">
              <span>
                <span className="block text-sm font-semibold text-slate-900">Envio automático</span>
                <span className="text-xs text-slate-500">Uma vez por dia, com as vendas de ontem já fechadas.</span>
              </span>
              <span className="relative inline-flex">
                <input type="checkbox" className="peer sr-only" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
                <span className="h-6 w-11 rounded-full bg-slate-200 transition peer-checked:bg-[#051647]" />
                <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5 peer-checked:bg-[#C4D600]" />
              </span>
            </label>

            <Field label="Horário">
              <div className="relative">
                <Clock3 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <select value={hour} onChange={(e) => setHour(Number(e.target.value))} className={`${inputClass} w-full pl-9`}>
                  {Array.from({ length: 18 }, (_, i) => i + 5).map((h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, "0")}:00
                    </option>
                  ))}
                </select>
              </div>
            </Field>

            <div className="space-y-2">
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">Números que recebem (com DDD)</span>
              {phones.map((p, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input value={p} onChange={(e) => setPhones(phones.map((x, j) => (j === i ? e.target.value : x)))} placeholder="(62) 99999-0000" inputMode="tel" className={`${inputClass} w-full cursor-text`} />
                  <button type="button" onClick={() => setPhones(phones.length > 1 ? phones.filter((_, j) => j !== i) : [""])} aria-label="Remover número" className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-xl border border-slate-200 text-slate-400 hover:text-rose-600">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
              {phones.length < 10 && (
                <button type="button" onClick={() => setPhones([...phones, ""])} className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#002187] hover:underline">
                  <Plus className="h-3.5 w-3.5" /> Adicionar número
                </button>
              )}
            </div>

            {state.settings.lastRun && (
              <p className="text-xs text-slate-500">
                Último envio: {state.settings.lastRun.day.split("-").reverse().join("/")} · {state.settings.lastRun.sent} enviado(s)
                {state.settings.lastRun.failed.length > 0 && `, ${state.settings.lastRun.failed.length} com falha`}
              </p>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" onClick={() => call("salvar")} disabled={busy !== null} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-[#051647] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#002187] disabled:opacity-60">
                {busy === "salvar" && <Loader2 className="h-4 w-4 animate-spin" />}
                Salvar
              </button>
              <button
                type="button"
                onClick={() => call("teste")}
                disabled={busy !== null || !approved || state.settings.phones.length === 0}
                title={!approved ? "Disponível depois que a Meta aprovar o modelo" : state.settings.phones.length === 0 ? "Salve um número primeiro" : "Envia o resumo agora para os números salvos"}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy === "teste" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                Enviar agora
              </button>
            </div>
          </div>

          <div>
            <span className="mb-2 block text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">Prévia com os números de ontem</span>
            {state.preview ? (
              <WhatsAppBubble body={state.preview.text} footer="Inteligência comercial · Óticas Brasil" buttons={[{ type: "URL", text: "Abrir o painel" }]} />
            ) : (
              <p className="rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-500">Prévia indisponível agora.</p>
            )}
          </div>
        </div>
      )}
    </EntityDialog>
  );
}
