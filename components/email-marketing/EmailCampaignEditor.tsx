"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, BarChart3, Check, Code2, Eye, FlaskConical, LayoutTemplate, Loader2, MousePointerClick, Pause, Play, Save, Search, Send, XCircle } from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useToast } from "@/components/ToastProvider";
import { EmailBuilder } from "@/components/email-marketing/EmailBuilder";
import { EmailSendDialog } from "@/components/email-marketing/EmailSendDialog";
import { EmailUsageCard, StatusBadge, dateTime, int, pct, type EmailStats } from "@/components/email-marketing/shared";
import { EMAIL_VARIABLES, SAMPLE_RECIPIENT, ensureUnsubscribe, parseDesign, personalize, renderEmailHtml, type EmailDesign } from "@/lib/email-marketing/blocks";
import type { EmailUsage } from "@/lib/email-marketing/limits";

type Campaign = {
  id: string; name: string; subject: string; preheader: string; fromName: string; replyTo: string; mode: "blocks" | "html";
  design: unknown; html: string; status: string; audience: { label?: string } | null; scheduledAt: string | null; startedAt: string | null; finishedAt: string | null; note: string | null;
};
type Detail = { campaign: Campaign; stats: EmailStats; usage: EmailUsage; sender: { address: string; name: string }; webhookConfigured: boolean };
type Draft = { name: string; subject: string; preheader: string; fromName: string; replyTo: string; mode: "blocks" | "html"; design: EmailDesign; html: string };
type View = "blocks" | "html" | "preview" | "results";

const inputClass = "h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white";

/** Editor da campanha de e-mail: dados do envio, blocos/HTML, prévia, teste, disparo e resultados. */
export function EmailCampaignEditor({ campaignId: id }: { campaignId: string }) {
  const toast = useToast();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("blocks");
  const [saveState, setSaveState] = useState<"saved" | "dirty" | "saving" | "error">("saved");
  const [sendOpen, setSendOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ title: string; description: string; label: string; destructive?: boolean; run: () => void | Promise<void> } | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSaved = useRef("");

  const load = useCallback(async (initial = false) => {
    const response = await fetch(`/api/email-marketing/campaigns/${id}`, { cache: "no-store" });
    const body = (await response.json().catch(() => null)) as (Detail & { error?: string }) | null;
    if (!response.ok || !body?.campaign) {
      setError(body?.error ?? "Não foi possível abrir a campanha.");
      return;
    }
    setDetail(body);
    if (initial) {
      const campaign = body.campaign;
      const next: Draft = { name: campaign.name, subject: campaign.subject, preheader: campaign.preheader, fromName: campaign.fromName, replyTo: campaign.replyTo, mode: campaign.mode === "html" ? "html" : "blocks", design: parseDesign(campaign.design), html: campaign.html };
      lastSaved.current = JSON.stringify(next);
      setDraft(next);
      setView(campaign.status !== "draft" ? "results" : next.mode);
    }
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- primeira carga
    void load(true);
  }, [load]);

  const status = detail?.campaign.status ?? "draft";
  const locked = status !== "draft";
  useEffect(() => {
    if (!["sending", "scheduled", "preparing"].includes(status)) return;
    const timer = setInterval(() => void load(), 8_000);
    return () => clearInterval(timer);
  }, [status, load]);

  const save = useCallback(async (value: Draft) => {
    const serialized = JSON.stringify(value);
    if (serialized === lastSaved.current) return setSaveState("saved");
    setSaveState("saving");
    const response = await fetch(`/api/email-marketing/campaigns/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(locked ? { name: value.name } : value) }).catch(() => null);
    if (!response?.ok) {
      const body = (await response?.json().catch(() => null)) as { error?: string } | null;
      setSaveState("error");
      toast.error("Não salvou", body?.error ?? "Verifique a conexão.");
      return;
    }
    lastSaved.current = serialized;
    setSaveState("saved");
  }, [id, locked, toast]);

  // Salva sozinho 1 s depois da última mudança.
  const update = (patch: Partial<Draft>) => {
    if (!draft) return;
    const next = { ...draft, ...patch };
    setDraft(next);
    setSaveState("dirty");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void save(next), 1000);
  };
  const flush = async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    if (draft) await save(draft);
  };

  const finalHtml = useMemo(() => {
    if (!draft) return "";
    const html = draft.mode === "html" ? draft.html : renderEmailHtml(draft.design, { preheader: draft.preheader, title: draft.subject });
    return personalize(ensureUnsubscribe(html), SAMPLE_RECIPIENT, true);
  }, [draft]);

  if (error) return <p role="alert" className="p-6 text-sm text-[#9a3d12]">{error} <Link href="/campanhas/email" className="cursor-pointer underline">Voltar</Link></p>;
  if (!draft || !detail) return <div className="grid min-h-[50vh] place-items-center"><Loader2 className="h-6 w-6 animate-spin text-[#002187]" /></div>;

  const switchToHtml = () => {
    if (draft.mode === "html") return setView("html");
    setConfirm({
      title: "Converter para código HTML?",
      description: "O layout atual vira HTML para você editar à mão. Dá para voltar aos blocos depois, mas as mudanças feitas no código se perdem.",
      label: "Converter",
      run: () => {
        update({ mode: "html", html: renderEmailHtml(draft.design, { preheader: draft.preheader, title: draft.subject }) });
        setView("html");
        setConfirm(null);
      },
    });
  };
  const switchToBlocks = () => {
    if (draft.mode === "blocks") return setView("blocks");
    setConfirm({
      title: "Voltar ao editor de blocos?",
      description: "O código HTML editado à mão será descartado e o e-mail volta ao último layout de blocos.",
      label: "Voltar aos blocos",
      destructive: true,
      run: () => { update({ mode: "blocks" }); setView("blocks"); setConfirm(null); },
    });
  };

  const control = async (action: "pause" | "resume" | "cancel") => {
    const response = await fetch(`/api/email-marketing/campaigns/${id}/send`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    if (!response.ok) toast.error("Campanha", body?.error ?? "Falhou.");
    await load();
  };

  const tabs: { key: View; label: string; icon: typeof Eye; show: boolean }[] = [
    { key: "results", label: "Resultados", icon: BarChart3, show: locked },
    { key: "blocks", label: "Arrastar e soltar", icon: LayoutTemplate, show: !locked || draft.mode === "blocks" },
    { key: "html", label: "Código HTML", icon: Code2, show: !locked || draft.mode === "html" },
    { key: "preview", label: "Prévia final", icon: Eye, show: true },
  ];

  return (
    <div className="flex min-h-[calc(100dvh-7rem)] flex-col gap-3">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Link href="/campanhas/email" onClick={() => void flush()} aria-label="Voltar" className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"><ArrowLeft className="h-4 w-4" /></Link>
          <input value={draft.name} onChange={(event) => update({ name: event.target.value })} aria-label="Nome da campanha" className="h-9 min-w-0 max-w-sm flex-1 rounded-lg border border-transparent bg-transparent px-2 text-lg font-bold text-slate-900 hover:border-slate-200 focus:border-slate-300 dark:text-white" />
          <StatusBadge status={status} />
          <span className="hidden items-center gap-1 text-xs text-slate-400 sm:inline-flex">
            {saveState === "saving" ? <><Loader2 className="h-3 w-3 animate-spin" />Salvando</> : saveState === "dirty" ? "Alterações não salvas" : saveState === "error" ? <span className="text-[#9a3d12]">Erro ao salvar</span> : <><Check className="h-3 w-3" />Salvo</>}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {!locked && (
            <>
              <button type="button" onClick={() => setTemplateOpen(true)} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"><Save className="h-4 w-4" />Salvar como modelo</button>
              <button type="button" onClick={() => { void flush(); setTestOpen(true); }} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[#002187] px-3 text-sm font-semibold text-[#002187] hover:bg-[#002187]/5 dark:border-[#C4D600] dark:text-[#C4D600]"><FlaskConical className="h-4 w-4" />Enviar teste</button>
              <button type="button" onClick={async () => { await flush(); if (!draft.subject.trim()) return toast.error("Falta o assunto", "Preencha o assunto antes de disparar."); setSendOpen(true); }} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#C4D600] px-4 text-sm font-bold text-[#051647] hover:brightness-95"><Send className="h-4 w-4" />Disparar</button>
            </>
          )}
          {status === "sending" && <button type="button" onClick={() => control("pause")} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-sm font-medium dark:border-slate-700"><Pause className="h-4 w-4" />Pausar</button>}
          {status === "paused" && <button type="button" onClick={() => control("resume")} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#051647] px-3 text-sm font-semibold text-white"><Play className="h-4 w-4" />Retomar</button>}
          {["sending", "paused", "scheduled"].includes(status) && (
            <button type="button" onClick={() => setConfirm({ title: "Cancelar o envio?", description: "Quem ainda não recebeu fica sem o e-mail.", label: "Cancelar envio", destructive: true, run: async () => { await control("cancel"); setConfirm(null); } })} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-red-200 px-3 text-sm font-medium text-red-600 hover:bg-red-50"><XCircle className="h-4 w-4" />Cancelar</button>
          )}
        </div>
      </div>

      {detail.campaign.note && <p className="rounded-xl border border-[#F7915E]/40 bg-[#F7915E]/10 px-3 py-2 text-xs font-medium text-[#9a3d12]">{detail.campaign.note}</p>}

      {/* Dados do e-mail */}
      <section className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:grid-cols-2 xl:grid-cols-4 dark:border-slate-800 dark:bg-[#07194f]">
        <label className="min-w-0 xl:col-span-2">
          <span className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">Assunto <span className="font-normal text-slate-400">{draft.subject.length}/120 ideal</span></span>
          <input value={draft.subject} disabled={locked} onChange={(event) => update({ subject: event.target.value })} placeholder="Ex.: {{primeiro_nome}}, separamos uma oferta para você" className={`mt-1 ${inputClass}`} />
          {!locked && (
            <span className="mt-1 flex flex-wrap gap-1">
              {EMAIL_VARIABLES.map((variable) => <button key={variable.key} type="button" onClick={() => update({ subject: `${draft.subject}${variable.key}` })} className="cursor-pointer rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#002187] hover:bg-slate-200 dark:bg-slate-800 dark:text-[#C4D600]">+ {variable.label}</button>)}
            </span>
          )}
        </label>
        <label className="min-w-0 xl:col-span-2">
          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Pré-cabeçalho <span className="font-normal text-slate-400">(texto cinza ao lado do assunto na caixa de entrada)</span></span>
          <input value={draft.preheader} disabled={locked} onChange={(event) => update({ preheader: event.target.value })} placeholder="Ex.: Até 40% off em armações e óculos de sol" className={`mt-1 ${inputClass}`} />
        </label>
        <label className="min-w-0">
          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Nome do remetente</span>
          <input value={draft.fromName} disabled={locked} onChange={(event) => update({ fromName: event.target.value })} placeholder={detail.sender.name} className={`mt-1 ${inputClass}`} />
          <span className="mt-0.5 block truncate text-[10px] text-slate-400">Sai de {detail.sender.address || "(remetente não configurado)"}</span>
        </label>
        <label className="min-w-0">
          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Respostas vão para (opcional)</span>
          <input type="email" value={draft.replyTo} disabled={locked} onChange={(event) => update({ replyTo: event.target.value })} placeholder="contato@oticasbrasil.com.br" className={`mt-1 ${inputClass}`} />
        </label>
        <div className="sm:col-span-2">
          <EmailUsageCard usage={detail.usage} compact />
        </div>
      </section>

      {/* Abas */}
      <div role="tablist" className="flex w-fit flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
        {tabs.filter((tab) => tab.show).map((tab) => (
          <button key={tab.key} type="button" role="tab" aria-selected={view === tab.key}
            onClick={() => (tab.key === "html" && !locked ? switchToHtml() : tab.key === "blocks" && !locked ? switchToBlocks() : setView(tab.key))}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${view === tab.key ? "bg-white text-[#051647] shadow-sm dark:bg-slate-700 dark:text-white" : "text-slate-500 hover:text-slate-800 dark:text-slate-400"}`}>
            <tab.icon className="h-3.5 w-3.5" />{tab.label}
          </button>
        ))}
      </div>

      {view === "blocks" && <EmailBuilder design={draft.design} onChange={(design) => update({ design })} readOnly={locked} />}
      {view === "html" && (
        <div className="grid min-h-[560px] flex-1 gap-3 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-[#07194f]">
            <p className="mb-2 text-[11px] text-slate-500">Cole ou escreva o HTML do e-mail. Use estilos inline e tabelas; JavaScript e CSS externo não funcionam em e-mail. Variáveis: {EMAIL_VARIABLES.map((variable) => variable.key).join(" ")} e {"{{descadastrar_url}}"} (se faltar, o rodapé de descadastro entra sozinho).</p>
            <textarea value={draft.html} disabled={locked} spellCheck={false} onChange={(event) => update({ html: event.target.value })} className="min-h-[480px] flex-1 resize-none rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-emerald-200 dark:border-slate-700" />
          </div>
          <PreviewFrame html={finalHtml} />
        </div>
      )}
      {view === "preview" && <PreviewFrame html={finalHtml} subject={personalize(draft.subject, SAMPLE_RECIPIENT, false)} preheader={personalize(draft.preheader, SAMPLE_RECIPIENT, false)} fromName={draft.fromName || detail.sender.name} />}
      {view === "results" && <Results campaignId={id} detail={detail} />}

      {sendOpen && <EmailSendDialog campaignId={id} usage={detail.usage} onClose={() => setSendOpen(false)} onStarted={() => { setSendOpen(false); toast.success("Campanha disparada", "Acompanhe o envio em Resultados."); void load(); setView("results"); }} />}
      {testOpen && <TestDialog campaignId={id} onClose={() => setTestOpen(false)} onSent={() => void load()} />}
      {templateOpen && <SaveTemplateDialog draft={draft} onClose={() => setTemplateOpen(false)} />}
      {confirm && <ConfirmDialog title={confirm.title} description={confirm.description} confirmLabel={confirm.label} variant={confirm.destructive ? "destructive" : "default"} onClose={() => setConfirm(null)} onConfirm={confirm.run} />}
    </div>
  );
}

/** Prévia real do e-mail (iframe isolado, sem scripts) com troca computador/celular. */
function PreviewFrame({ html, subject, preheader, fromName }: { html: string; subject?: string; preheader?: string; fromName?: string }) {
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  return (
    <div className="flex min-h-[560px] min-w-0 flex-1 flex-col rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#07194f]">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-800">
        {subject !== undefined ? (
          <div className="min-w-0 text-xs">
            <p className="truncate font-bold text-slate-900 dark:text-white">{fromName}</p>
            <p className="truncate text-slate-700 dark:text-slate-200">{subject || "(sem assunto)"} <span className="text-slate-400">— {preheader}</span></p>
          </div>
        ) : <span className="text-xs font-semibold text-slate-500">Prévia</span>}
        <div className="flex shrink-0 gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
          {(["desktop", "mobile"] as const).map((value) => (
            <button key={value} type="button" onClick={() => setDevice(value)} className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold ${device === value ? "bg-white text-[#051647] shadow-sm dark:bg-slate-700 dark:text-white" : "text-slate-500"}`}>{value === "desktop" ? "Computador" : "Celular"}</button>
          ))}
        </div>
      </div>
      <div className="flex flex-1 overflow-auto bg-slate-100 p-3 dark:bg-slate-900">
        {/* Largura fixa: em painel estreito rola para o lado, sem virar a versão de celular por engano. */}
        <iframe title="Prévia do e-mail" sandbox="" srcDoc={html} className="mx-auto min-h-[520px] shrink-0 self-stretch rounded-lg border border-slate-200 bg-white shadow-sm transition-[width]" style={{ width: device === "desktop" ? 720 : 377 }} />
      </div>
    </div>
  );
}

type RecipientRow = { id: string; email: string; name: string; status: string; sentAt: string | null; openedAt: string | null; clickedAt: string | null; failureReason: string | null };
const SEND_STATUS: Record<string, string> = { queued: "Na fila", sending: "Enviando", sent: "Enviado", delivered: "Entregue", opened: "Abriu", clicked: "Clicou", bounced: "Voltou", complained: "Marcou spam", failed: "Falhou", skipped: "Não enviado" };

function Results({ campaignId, detail }: { campaignId: string; detail: Detail }) {
  const stats = detail.stats;
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ rows: RecipientRow[]; total: number; pageSize: number } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/email-marketing/campaigns/${campaignId}/recipients?status=${filter}&q=${encodeURIComponent(search)}&page=${page}`, { signal: controller.signal, cache: "no-store" })
        .then((response) => response.json())
        .then((body: { rows?: RecipientRow[]; total?: number; pageSize?: number }) => setData({ rows: body.rows ?? [], total: body.total ?? 0, pageSize: body.pageSize ?? 50 }))
        .catch(() => undefined);
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [campaignId, filter, search, page, detail]);

  const cards = [
    { label: "Na fila", value: int(stats.queued), hint: detail.campaign.status === "scheduled" ? `Agendada ${dateTime(detail.campaign.scheduledAt)}` : "" },
    { label: "Enviados", value: int(stats.sent), hint: `de ${int(stats.total)}` },
    { label: "Entregues", value: pct(stats.delivered, stats.sent), hint: int(stats.delivered) },
    { label: "Abriram", value: pct(stats.opened, stats.delivered), hint: int(stats.opened) },
    { label: "Clicaram", value: pct(stats.clicked, stats.delivered), hint: int(stats.clicked) },
    { label: "Voltaram / spam", value: int(stats.bounced + stats.complained), hint: `${int(stats.failed)} falhas` },
  ];
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-3">
      <section className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:grid-cols-3 xl:grid-cols-6 dark:border-slate-800 dark:bg-[#07194f]">
        {cards.map((card) => (
          <div key={card.label} className="min-w-0 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
            <p className="truncate text-[11px] font-semibold text-slate-500 dark:text-slate-400">{card.label}</p>
            <p className="mt-1 text-lg font-bold tabular-nums text-slate-900 dark:text-white">{card.value}</p>
            {card.hint && <p className="truncate text-[10px] text-slate-400">{card.hint}</p>}
          </div>
        ))}
        <p className="col-span-full text-[11px] text-slate-500">Público: {detail.campaign.audience?.label || "—"} · Início {dateTime(detail.campaign.startedAt)}{detail.campaign.finishedAt ? ` · Fim ${dateTime(detail.campaign.finishedAt)}` : ""}{!detail.webhookConfigured ? " · Entregas, aberturas e cliques dependem do webhook do Resend." : ""}</p>
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#07194f]">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3 dark:border-slate-800">
          <select value={filter} onChange={(event) => { setFilter(event.target.value); setPage(0); }} className="h-9 cursor-pointer rounded-lg border border-slate-200 px-2 text-sm dark:border-slate-700 dark:bg-slate-900" aria-label="Filtrar por status">
            <option value="">Todos os status</option>
            {Object.entries(SEND_STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <label className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Buscar nome ou e-mail" className="h-9 w-60 rounded-lg border border-slate-200 pl-8 pr-3 text-sm dark:border-slate-700 dark:bg-slate-900" />
          </label>
          <span className="ml-auto text-xs text-slate-500">{data ? `${int(data.total)} destinatário(s)` : ""}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-800/50">
              <tr><th className="px-4 py-2">Destinatário</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Enviado</th><th className="px-3 py-2">Abriu</th><th className="px-3 py-2">Clicou</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.rows ?? []).map((row) => (
                <tr key={row.id}>
                  <td className="max-w-[320px] px-4 py-2"><p className="truncate font-medium text-slate-900 dark:text-white">{row.name || "—"}</p><p className="truncate text-xs text-slate-500">{row.email}</p></td>
                  <td className="px-3 py-2 text-xs"><span className="font-semibold">{SEND_STATUS[row.status] ?? row.status}</span>{row.failureReason && <p className="max-w-[240px] break-words text-[11px] text-[#9a3d12]">{row.failureReason}</p>}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">{dateTime(row.sentAt)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">{row.openedAt ? dateTime(row.openedAt) : "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">{row.clickedAt ? <span className="inline-flex items-center gap-1"><MousePointerClick className="h-3 w-3" />{dateTime(row.clickedAt)}</span> : "—"}</td>
                </tr>
              ))}
              {data && data.rows.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">Nenhum destinatário neste filtro.</td></tr>}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <div className="flex items-center justify-end gap-2 border-t border-slate-200 p-3 text-xs dark:border-slate-800">
            <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)} className="h-8 cursor-pointer rounded-lg border border-slate-200 px-3 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700">Anterior</button>
            <span>{page + 1} de {pages}</span>
            <button type="button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)} className="h-8 cursor-pointer rounded-lg border border-slate-200 px-3 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700">Próxima</button>
          </div>
        )}
      </section>
    </div>
  );
}

function TestDialog({ campaignId, onClose, onSent }: { campaignId: string; onClose: () => void; onSent: () => void }) {
  const toast = useToast();
  const [to, setTo] = useState("");
  const [sending, setSending] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const emails = to.split(/[\s,;]+/).map((value) => value.trim()).filter(Boolean);
    if (emails.length === 0) return;
    setSending(true);
    const response = await fetch(`/api/email-marketing/campaigns/${campaignId}/test`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to: emails.slice(0, 5) }) }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as { sent?: number; error?: string } | null;
    setSending(false);
    if (!response?.ok) return toast.error("Teste não enviado", body?.error ?? "Falhou.");
    toast.success("Teste enviado", `Confira a caixa de entrada (e o spam) de ${emails.slice(0, 5).join(", ")}.`);
    onSent();
    onClose();
  };
  return (
    <EntityDialog titleId="email-test" title="Enviar teste" description="Receba o e-mail como o cliente vai ver. Até 5 endereços; conta na cota do plano." onClose={onClose} size="sm">
      <form onSubmit={submit} className="space-y-3">
        <input autoFocus value={to} onChange={(event) => setTo(event.target.value)} placeholder="voce@oticasbrasil.com.br, outro@email.com" className={inputClass} />
        <p className="text-[11px] text-slate-500">As variáveis usam o seu nome. O assunto chega com [TESTE] na frente.</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-9 cursor-pointer rounded-lg border border-slate-200 px-4 text-sm dark:border-slate-700">Cancelar</button>
          <button type="submit" disabled={sending || !to.trim()} className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#051647] px-4 text-sm font-semibold text-white hover:bg-[#002187] disabled:cursor-not-allowed disabled:opacity-60">{sending && <Loader2 className="h-4 w-4 animate-spin" />}Enviar teste</button>
        </div>
      </form>
    </EntityDialog>
  );
}

function SaveTemplateDialog({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(draft.name);
  const [saving, setSaving] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    const response = await fetch("/api/email-marketing/templates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, subject: draft.subject, preheader: draft.preheader, mode: draft.mode, design: draft.design, html: draft.html }) }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as { error?: string } | null;
    setSaving(false);
    if (!response?.ok) return toast.error("Modelo", body?.error ?? "Falhou.");
    toast.success("Modelo salvo", "Aparece em Nova campanha e na aba Modelos salvos.");
    onClose();
  };
  return (
    <EntityDialog titleId="email-template" title="Salvar como modelo" description="Guarda o layout, o assunto e o pré-cabeçalho para usar em outras campanhas." onClose={onClose} size="sm">
      <form onSubmit={submit} className="space-y-3">
        <input autoFocus required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} className={inputClass} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-9 cursor-pointer rounded-lg border border-slate-200 px-4 text-sm dark:border-slate-700">Cancelar</button>
          <button type="submit" disabled={saving || !name.trim()} className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#051647] px-4 text-sm font-semibold text-white hover:bg-[#002187] disabled:cursor-not-allowed disabled:opacity-60">{saving && <Loader2 className="h-4 w-4 animate-spin" />}Salvar</button>
        </div>
      </form>
    </EntityDialog>
  );
}
