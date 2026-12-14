"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, ClipboardList, FileSpreadsheet, Layers, Loader2, Send, Users, X } from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import { useCrmData } from "@/hooks/useCrmData";
import { storeDisplayName } from "@/lib/stores";
import { PRESET_AUDIENCE_CRITERIA, resolveSegmentContactIds, type AudienceCriterionDef, type AudienceSegment } from "@/lib/segment-audience-client";
import type { EmailUsage } from "@/lib/email-marketing/limits";
import { int } from "@/components/email-marketing/shared";

type Summary = { total: number; valid: number; invalid: number; optedOut: number; bounced: number; duplicates: number; selected: number };
type Kind = "segments" | "all" | "file" | "emails";
type UploadedSheet = { fileName: string; rows: number; contactIds: string[]; withEmail?: number; created?: number; emailsAdded?: number };
type AudiencePayload = { kind: "all"; limit?: number } | { kind: "contacts"; contactIds: string[]; label: string; limit?: number } | { kind: "emails"; emails: string[]; limit?: number };

const optionClass = (active: boolean) => `flex min-w-0 cursor-pointer items-start gap-2 rounded-xl border p-3 text-left ${active ? "border-[#002187] bg-[#002187]/5 dark:border-[#C4D600]" : "border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"}`;

/** Escolha do público (segmentos, todos com e-mail, planilha ou lista colada), conferência da cota e disparo/agendamento. */
export function EmailSendDialog({ campaignId, usage, onClose, onStarted }: { campaignId: string; usage: EmailUsage | null; onClose: () => void; onStarted: () => void }) {
  const { data: segments, isLoading: segmentsLoading } = useCrmData<AudienceSegment[]>("segments", [], { autoSave: false });
  const { data: savedCriteria } = useCrmData<AudienceCriterionDef[]>("criteria", [], { autoSave: false });
  const [stores, setStores] = useState<{ number: number; name?: string }[]>([]);
  const [kind, setKind] = useState<Kind>("segments");
  const [selectedSegments, setSelectedSegments] = useState<string[]>([]);
  const [emailsText, setEmailsText] = useState("");
  const [sheets, setSheets] = useState<UploadedSheet[]>([]);
  const [uploading, setUploading] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [limitOn, setLimitOn] = useState(true);
  const [limit, setLimit] = useState(() => Math.max(1, usage?.availableMonth ?? 100));
  const [when, setWhen] = useState<"now" | "later">("now");
  const [scheduleAt, setScheduleAt] = useState("");
  const [preview, setPreview] = useState<{ summary: Summary; estimatedDays: number; payload: AudiencePayload } | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/segments/audience").then((response) => response.json()).then((body: { data?: { number: number; name?: string }[] }) => setStores(body.data ?? [])).catch(() => undefined);
  }, []);

  const criteria = useMemo<AudienceCriterionDef[]>(() => [
    ...PRESET_AUDIENCE_CRITERIA,
    ...stores.map((store) => ({ id: `store-${store.number}`, nome: storeDisplayName(store), tipo: "loja" as const })),
    ...savedCriteria.filter((criterion) => !PRESET_AUDIENCE_CRITERIA.some((preset) => preset.id === criterion.id) && !criterion.id.startsWith("store-")),
  ], [stores, savedCriteria]);

  // Qualquer mudança no público invalida a conferência anterior.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- descarta a prévia ao mudar o público
    setPreview(null);
  }, [kind, selectedSegments, emailsText, sheets, limitOn, limit]);

  /** Planilhas com coluna de e-mail (ou CPF/celular): cruzadas com a base pela mesma importação de /segmentos. */
  const uploadSheets = async (files: File[]) => {
    setError("");
    for (const file of files) {
      setUploading(file.name);
      try {
        if (!/\.(xlsx|csv|txt)$/i.test(file.name)) throw new Error("formato não suportado (use .xlsx ou .csv)");
        const body = new FormData();
        body.append("file", file);
        const response = await fetch("/api/segments/import", { method: "POST", body });
        const data = (await response.json().catch(() => null)) as (UploadedSheet & { error?: string }) | null;
        if (!response.ok || !data) throw new Error(data?.error ?? "não foi possível ler a planilha");
        setSheets((list) => [...list, { fileName: data.fileName, rows: data.rows, contactIds: data.contactIds, withEmail: data.withEmail, created: data.created, emailsAdded: data.emailsAdded }]);
      } catch (cause) {
        setError(`${file.name}: ${cause instanceof Error ? cause.message : "não foi possível ler a planilha"}`);
      }
    }
    setUploading("");
    if (fileRef.current) fileRef.current.value = "";
  };

  const audienceLabel = () => {
    if (kind === "all") return "Todos os contatos com e-mail";
    if (kind === "emails") return "Lista de e-mails colada";
    if (kind === "file") return `Planilha: ${sheets.map((sheet) => sheet.fileName).join(", ")}`;
    return segments.filter((segment) => selectedSegments.includes(segment.id)).map((segment) => segment.nome).join(", ");
  };

  const buildPayload = async (): Promise<AudiencePayload> => {
    const cap = limitOn && limit > 0 ? { limit } : {};
    if (kind === "all") return { kind: "all", ...cap };
    if (kind === "emails") {
      const emails = emailsText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      if (emails.length === 0) throw new Error("Cole pelo menos um e-mail (um por linha).");
      return { kind: "emails", emails, ...cap };
    }
    if (kind === "file") {
      const contactIds = [...new Set(sheets.flatMap((sheet) => sheet.contactIds))];
      if (contactIds.length === 0) throw new Error("Suba pelo menos uma planilha com contatos.");
      return { kind: "contacts", contactIds, label: audienceLabel(), ...cap };
    }
    const chosen = segments.filter((segment) => selectedSegments.includes(segment.id));
    if (chosen.length === 0) throw new Error("Escolha pelo menos um segmento.");
    const contactIds = await resolveSegmentContactIds(chosen, criteria);
    return { kind: "contacts", contactIds, label: audienceLabel(), ...cap };
  };

  const check = async () => {
    setLoading(true);
    setError("");
    try {
      const payload = await buildPayload();
      const response = await fetch(`/api/email-marketing/campaigns/${campaignId}/send`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "preview", audience: payload }) });
      const body = (await response.json().catch(() => null)) as { summary?: Summary; estimatedDays?: number | null; error?: string } | null;
      if (!response.ok || !body?.summary) throw new Error(body?.error ?? "Não foi possível conferir o público.");
      setPreview({ summary: body.summary, estimatedDays: body.estimatedDays ?? Infinity, payload });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível conferir o público.");
    } finally {
      setLoading(false);
    }
  };

  const start = async () => {
    if (!preview) return;
    let scheduledAt: string | null = null;
    if (when === "later") {
      if (!scheduleAt) return setError("Escolha a data e a hora do envio.");
      // Horário de Brasília (o campo não tem fuso).
      scheduledAt = `${scheduleAt}:00-03:00`;
      if (new Date(scheduledAt).getTime() < Date.now() + 60_000) return setError("Escolha um horário no futuro.");
    }
    setSending(true);
    setError("");
    try {
      const response = await fetch(`/api/email-marketing/campaigns/${campaignId}/send`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start", audience: preview.payload, audienceLabel: audienceLabel(), scheduledAt }) });
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(body?.error ?? "Não foi possível disparar.");
      onStarted();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível disparar.");
      setSending(false);
    }
  };

  const days = preview?.estimatedDays;

  return (
    <EntityDialog titleId="email-send" title="Disparar campanha" description="Escolha quem recebe, confira a cota e envie agora ou agende." onClose={onClose} size="center">
      <div className="space-y-5">
        <fieldset>
          <legend className="text-xs font-bold text-slate-800 dark:text-slate-100">1. Público</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <button type="button" onClick={() => setKind("segments")} className={optionClass(kind === "segments")}><Layers className="mt-0.5 h-4 w-4 shrink-0 text-[#002187]" /><span><b className="block text-sm">Segmentos</b><span className="text-xs text-slate-500">Os mesmos de /segmentos</span></span></button>
            <button type="button" onClick={() => setKind("all")} className={optionClass(kind === "all")}><Users className="mt-0.5 h-4 w-4 shrink-0 text-[#002187]" /><span><b className="block text-sm">Todos com e-mail</b><span className="text-xs text-slate-500">Prioriza quem mais compra</span></span></button>
            <button type="button" onClick={() => setKind("file")} className={optionClass(kind === "file")}><FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0 text-[#002187]" /><span><b className="block text-sm">Subir planilha</b><span className="text-xs text-slate-500">.xlsx ou .csv com coluna E-mail</span></span></button>
            <button type="button" onClick={() => setKind("emails")} className={optionClass(kind === "emails")}><ClipboardList className="mt-0.5 h-4 w-4 shrink-0 text-[#002187]" /><span><b className="block text-sm">Colar lista</b><span className="text-xs text-slate-500">Um e-mail por linha</span></span></button>
          </div>
          {kind === "segments" && (
            <div className="mt-3 max-h-52 overflow-y-auto rounded-xl border border-slate-200 p-2 dark:border-slate-700">
              {segmentsLoading ? <p className="p-2 text-xs text-slate-500">Carregando segmentos...</p> : segments.length === 0 ? <p className="p-2 text-xs text-slate-500">Nenhum segmento criado. Crie em /segmentos.</p> : segments.map((segment) => (
                <label key={segment.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                  <input type="checkbox" className="h-4 w-4 cursor-pointer accent-[#002187]" checked={selectedSegments.includes(segment.id)} onChange={(event) => setSelectedSegments((current) => event.target.checked ? [...current, segment.id] : current.filter((id) => id !== segment.id))} />
                  <span className="min-w-0 truncate">{segment.nome}</span>
                </label>
              ))}
            </div>
          )}
          {kind === "file" && (
            <div className="mt-3 space-y-2">
              <input ref={fileRef} type="file" multiple accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="hidden" onChange={(event) => void uploadSheets(Array.from(event.target.files ?? []))} />
              <button type="button" disabled={!!uploading} onClick={() => fileRef.current?.click()} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); if (!uploading) void uploadSheets(Array.from(event.dataTransfer.files ?? [])); }} className="flex w-full min-w-0 cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 px-3 py-3 text-left hover:border-[#002187] hover:bg-[#002187]/5 disabled:cursor-wait disabled:opacity-70 dark:border-slate-600 dark:hover:border-[#C4D600]">
                {uploading ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#002187]" /> : <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#002187]" />}
                <span className="min-w-0">
                  <b className="block break-words text-xs">{uploading ? `Lendo ${uploading}...` : sheets.length ? "Adicionar mais planilhas" : "Selecionar ou arrastar planilhas (.xlsx ou .csv)"}</b>
                  <span className="block break-words text-[11px] text-slate-500">Coluna E-mail (e, se tiver, Nome, CPF ou Celular). Quem não existe no CRM é cadastrado; quem já existe sem e-mail ganha o da planilha.</span>
                </span>
              </button>
              {sheets.map((sheet, index) => (
                <div key={`${sheet.fileName}-${index}`} className="flex min-w-0 items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/60">
                  <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-[#002187] dark:text-[#C4D600]" />
                  <span className="min-w-0 flex-1 break-words"><b>{sheet.fileName}</b> · {int(sheet.contactIds.length)} contatos{sheet.withEmail !== undefined ? ` · ${int(sheet.withEmail)} com e-mail` : ""}{sheet.created ? ` · ${int(sheet.created)} novos no CRM` : ""}</span>
                  <button type="button" onClick={() => setSheets((list) => list.filter((_, position) => position !== index))} aria-label={`Remover ${sheet.fileName}`} className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-md text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700"><X className="h-3.5 w-3.5" /></button>
                </div>
              ))}
            </div>
          )}
          {kind === "emails" && (
            <textarea rows={6} value={emailsText} onChange={(event) => setEmailsText(event.target.value)} placeholder={"maria@email.com\nJoão Silva <joao@email.com>\nana@email.com;Ana"} className="mt-3 w-full rounded-xl border border-slate-200 p-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-900" />
          )}
          <p className="mt-2 text-[11px] text-slate-500">Ficam de fora sozinhos: quem se descadastrou (e-mail ou WhatsApp), e-mails inválidos, repetidos e que já voltaram ou marcaram spam.</p>
        </fieldset>

        <fieldset>
          <legend className="text-xs font-bold text-slate-800 dark:text-slate-100">2. Quantidade</legend>
          <label className="mt-2 flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={limitOn} onChange={(event) => setLimitOn(event.target.checked)} className="h-4 w-4 cursor-pointer accent-[#002187]" />
            Enviar no máximo para
            <input type="number" min={1} value={limit} disabled={!limitOn} onChange={(event) => setLimit(Math.max(1, Number(event.target.value) || 1))} className="h-8 w-24 rounded-lg border border-slate-200 px-2 text-sm disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900" />
            pessoas
          </label>
          {usage && <p className="mt-1 text-[11px] text-slate-500">Restam {int(usage.availableMonth)} e-mails este mês e {int(usage.availableToday)} hoje. Acima disso, a campanha espera a cota renovar e continua sozinha.</p>}
        </fieldset>

        <button type="button" onClick={check} disabled={loading} className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-[#002187] text-sm font-semibold text-[#002187] hover:bg-[#002187]/5 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#C4D600] dark:text-[#C4D600]">
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}Conferir público
        </button>

        {preview && (
          <div className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
            <p className="text-base font-bold text-slate-900 dark:text-white">{int(preview.summary.selected)} pessoa(s) vão receber</p>
            <ul className="mt-1 grid grid-cols-2 gap-x-4 text-xs text-slate-600 dark:text-slate-300">
              <li>No público: {int(preview.summary.total)}</li>
              <li>Com e-mail válido: {int(preview.summary.valid)}</li>
              <li>Sem e-mail / inválido: {int(preview.summary.invalid)}</li>
              <li>Descadastrados: {int(preview.summary.optedOut)}</li>
              <li>Repetidos: {int(preview.summary.duplicates)}</li>
              <li>Voltaram/spam antes: {int(preview.summary.bounced)}</li>
            </ul>
            {days !== undefined && days > 1 && (
              <p className="mt-2 text-xs font-semibold text-[#9a3d12] dark:text-[#F7915E]">{Number.isFinite(days) ? `Pelo limite do plano, o envio leva cerca de ${days} dias.` : "O limite do plano está zerado: o envio fica parado até aumentar a cota."}</p>
            )}
          </div>
        )}

        <fieldset>
          <legend className="text-xs font-bold text-slate-800 dark:text-slate-100">3. Quando</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => setWhen("now")} className={`${optionClass(when === "now")} flex-1`}><Send className="h-4 w-4 text-[#002187]" /><b className="text-sm">Enviar agora</b></button>
            <button type="button" onClick={() => setWhen("later")} className={`${optionClass(when === "later")} flex-1`}><CalendarClock className="h-4 w-4 text-[#002187]" /><b className="text-sm">Agendar</b></button>
          </div>
          {when === "later" && <input type="datetime-local" value={scheduleAt} onChange={(event) => setScheduleAt(event.target.value)} className="mt-2 h-10 rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-900" aria-label="Data e hora (Brasília)" />}
        </fieldset>

        {error && <p role="alert" className="text-sm font-medium text-[#9a3d12] dark:text-[#F7915E]">{error}</p>}

        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-700">
          <button type="button" onClick={onClose} className="h-10 cursor-pointer rounded-lg border border-slate-200 px-4 text-sm font-medium dark:border-slate-700">Voltar</button>
          <button type="button" disabled={!preview || preview.summary.selected === 0 || sending} onClick={start} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#C4D600] px-4 text-sm font-bold text-[#051647] hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {when === "later" ? "Agendar" : "Disparar"}{preview ? ` para ${int(preview.summary.selected)}` : ""}
          </button>
        </div>
      </div>
    </EntityDialog>
  );
}
