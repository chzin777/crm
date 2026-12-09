"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronLeft, ChevronRight, Clock3, Filter, Loader2, MessageCircleReply, RefreshCw, Search, Send, X } from "lucide-react";
import { usePhoneDisplay } from "@/hooks/usePhoneDisplay";
import { BulkSendMessageDialog, type BulkRecipient } from "@/components/BulkSendMessageDialog";

type RecipientStatus = "queued" | "sent" | "delivered" | "read" | "replied" | "failed";
type RecipientRow = { id: string; name: string; phone: string; status: RecipientStatus; at: string; failureReason: string | null; reply?: string | null; conversationId?: string | null; window?: "inside" | "outside"; optedOut?: boolean };
type ReplySummary = { groups: { key: string; label: string; count: number; negative: boolean }[]; replied: number; matched: number; eligible: number; optedOut: number; inside: number; outside: number };
type RecipientsResponse = { data?: RecipientRow[]; total?: number; pageSize?: number; summary?: ReplySummary; error?: string };
type WindowFilter = "all" | "inside" | "outside";
const WINDOW_FILTERS: { value: WindowFilter; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "inside", label: "Dentro de 24h" },
  { value: "outside", label: "Fora de 24h" },
];

const STATUS_LABEL: Record<RecipientStatus, string> = {
  queued: "Na fila",
  sent: "Enviado",
  delivered: "Entregue",
  read: "Lido",
  replied: "Respondeu",
  failed: "Erro",
};
const STATUS_CLASS: Record<RecipientStatus, string> = {
  queued: "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400",
  sent: "bg-blue-50 text-[#002187] dark:bg-blue-900/30 dark:text-blue-300",
  delivered: "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
  read: "bg-[#C4D600]/20 text-[#051647] dark:text-[#C4D600]",
  replied: "bg-[#002187] text-white dark:bg-[#C4D600] dark:text-[#051647]",
  failed: "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300",
};
const FILTERS: { value: "" | RecipientStatus; label: string }[] = [
  { value: "", label: "Todos" },
  { value: "sent", label: "Enviados" },
  { value: "delivered", label: "Entregues" },
  { value: "read", label: "Lidos" },
  { value: "replied", label: "Responderam" },
  { value: "failed", label: "Erros" },
];

const formatPhone = (phone: string) => {
  const digits = phone.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return phone;
};
const formatDate = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

/** Lista paginada dos destinatários de um disparo com o status individual; atualiza sozinha enquanto o envio roda. */
export function CampaignRecipientsLog({ campaignId, live, campaignName }: { campaignId: string; live: boolean; /** Com nome: mostra o novo disparo para quem respondeu. */ campaignName?: string }) {
  const phoneDisplay = usePhoneDisplay();
  const [rows, setRows] = useState<RecipientRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"" | RecipientStatus>("");
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  // Filtros pelo conteúdo da resposta (só na aba "Responderam"): atalho da resposta, palavra-chave, sem negativas e janela 24h.
  const [replyGroup, setReplyGroup] = useState("");
  const [replyQuery, setReplyQuery] = useState("");
  const [replyText, setReplyText] = useState("");
  const [noNegative, setNoNegative] = useState(false);
  const [windowFilter, setWindowFilter] = useState<WindowFilter>("all");
  const [summary, setSummary] = useState<ReplySummary | null>(null);
  const replying = status === "replied";
  const replyFiltered = replying && Boolean(replyGroup || replyText || noNegative || windowFilter !== "all");
  const replyParams = (params: URLSearchParams) => {
    if (!replying) return;
    if (replyGroup) params.set("reply", replyGroup);
    if (replyText) params.set("replyText", replyText);
    if (noNegative) params.set("noNegative", "1");
    if (windowFilter !== "all") params.set("window", windowFilter);
  };
  const clearReplyFilters = () => { setReplyGroup(""); setReplyQuery(""); setReplyText(""); setNoNegative(false); setWindowFilter("all"); setPage(1); };
  // Novo disparo para quem respondeu (mesma busca do painel), com a regra das 24h no diálogo de envio.
  const [resend, setResend] = useState<BulkRecipient[] | null>(null);
  const [resendNote, setResendNote] = useState("");
  const [loadingResend, setLoadingResend] = useState(false);
  const canResend = Boolean(campaignName) && (status === "" || status === "replied");
  const openResend = async () => {
    setLoadingResend(true);
    setResendNote("");
    try {
      const params = new URLSearchParams({ audience: "replied" });
      if (search) params.set("q", search);
      replyParams(params);
      const response = await fetch(`/api/campaigns/${encodeURIComponent(campaignId)}/recipients?${params.toString()}`, { cache: "no-store" });
      const body = (await response.json().catch(() => null)) as { data?: BulkRecipient[]; matched?: number; optedOut?: number; invalid?: number; error?: string } | null;
      if (!response.ok) throw new Error(body?.error ?? "Não foi possível carregar quem respondeu.");
      const left = [body?.optedOut ? `${body.optedOut} pediram para não receber campanhas` : "", body?.invalid ? `${body.invalid} sem WhatsApp válido` : ""].filter(Boolean).join(" e ");
      if (!body?.data?.length) { setResendNote(left ? `Ninguém disponível para o novo disparo (${left}).` : "Ninguém respondeu com esse filtro."); return; }
      setResendNote(`${(body.matched ?? body.data.length).toLocaleString("pt-BR")} no filtro · ${body.data.length.toLocaleString("pt-BR")} elegíveis${left ? ` (fora: ${left})` : ""}.`);
      setResend(body.data);
    } catch (err) {
      setResendNote(err instanceof Error ? err.message : "Não foi possível carregar quem respondeu.");
    } finally {
      setLoadingResend(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(query.trim()); setPage(1); }, 350);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const timer = window.setTimeout(() => { setReplyText(replyQuery.trim()); setPage(1); }, 350);
    return () => window.clearTimeout(timer);
  }, [replyQuery]);

  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => setTick((value) => value + 1), 4000);
    return () => window.clearInterval(timer);
  }, [live]);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page) });
    if (search) params.set("q", search);
    if (status) params.set("status", status);
    if (status === "replied") params.set("summary", "1");
    replyParams(params);
    fetch(`/api/campaigns/${encodeURIComponent(campaignId)}/recipients?${params.toString()}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as RecipientsResponse | null;
        if (!response.ok) throw new Error(body?.error ?? "Não foi possível carregar os destinatários.");
        setRows(body?.data ?? []);
        setTotal(body?.total ?? 0);
        setPageSize(body?.pageSize ?? 25);
        setSummary(body?.summary ?? null);
        setError("");
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Não foi possível carregar os destinatários.");
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- replyParams lê os filtros listados abaixo
  }, [campaignId, page, search, status, tick, replyGroup, replyText, noNegative, windowFilter]);

  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="flex h-full min-h-0 flex-col rounded-xl border border-slate-200 dark:border-slate-700">
      <div className="shrink-0 space-y-2 border-b border-slate-100 p-3 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Destinatários do disparo</p>
          <span className="flex items-center gap-1 text-[10px] text-slate-400">
            {live && <RefreshCw className="h-3 w-3 animate-spin" />}
            {total.toLocaleString("pt-BR")} contato{total === 1 ? "" : "s"}
          </span>
        </div>
        <label className="relative block">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar por nome ou telefone"
            aria-label="Buscar destinatário"
            className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 text-xs text-slate-900 outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]"
          />
        </label>
        <div className="flex flex-wrap gap-1">
          {FILTERS.map((filter) => (
            <button
              key={filter.value || "all"}
              type="button"
              onClick={() => { setStatus(filter.value); setPage(1); }}
              className={`h-6 rounded-md px-2 text-[10px] font-semibold transition-colors cursor-pointer ${status === filter.value ? "bg-[#051647] text-white dark:bg-[#C4D600] dark:text-[#051647]" : "bg-slate-100 text-slate-500 hover:text-slate-800 dark:bg-slate-800 dark:text-slate-400 dark:hover:text-white"}`}
            >
              {filter.label}
            </button>
          ))}
        </div>
        {replying && (
          <section aria-label="Filtrar pelo conteúdo da resposta" className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2 dark:border-slate-700 dark:bg-white/[0.03]">
            <div className="flex items-center justify-between gap-2">
              <p className="flex min-w-0 items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400"><Filter className="h-3 w-3 shrink-0" /><span className="truncate">Respondeu o quê</span></p>
              {replyFiltered && <button type="button" onClick={clearReplyFilters} className="shrink-0 cursor-pointer rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-[#002187] hover:bg-white dark:text-[#C4D600] dark:hover:bg-white/10">Limpar</button>}
            </div>
            {summary && summary.groups.length > 0 && (
              <div className="flex max-h-[4.5rem] flex-wrap gap-1 overflow-y-auto" role="group" aria-label="Respostas mais frequentes">
                {summary.groups.map((group) => {
                  const active = replyGroup === group.key;
                  return (
                    <button
                      key={group.key}
                      type="button"
                      aria-pressed={active}
                      title={`${group.count} contato(s) responderam "${group.label}"`}
                      onClick={() => { setReplyGroup(active ? "" : group.key); setPage(1); }}
                      className={`inline-flex h-6 max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px] font-semibold transition-colors ${active ? "border-[#051647] bg-[#051647] text-white dark:border-[#C4D600] dark:bg-[#C4D600] dark:text-[#051647]" : group.negative ? "border-[#F7915E]/40 bg-white text-[#9a3d12] hover:bg-[#F7915E]/10 dark:bg-transparent dark:text-[#F7915E]" : "border-slate-200 bg-white text-slate-700 hover:border-[#002187] dark:border-slate-700 dark:bg-transparent dark:text-slate-200"}`}
                    >
                      <span className="min-w-0 truncate">{group.label}</span>
                      <span className="shrink-0 tabular-nums opacity-70">{group.count}</span>
                    </button>
                  );
                })}
              </div>
            )}
            <label className="relative block">
              <MessageCircleReply className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={replyQuery}
                onChange={(event) => setReplyQuery(event.target.value)}
                placeholder="Palavra ou frase da resposta"
                aria-label="Buscar no conteúdo da resposta"
                className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 text-xs text-slate-900 outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]"
              />
            </label>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <div className="flex gap-0.5 rounded-md bg-slate-100 p-0.5 dark:bg-slate-800" role="group" aria-label="Janela de 24 horas">
                {WINDOW_FILTERS.map((item) => (
                  <button key={item.value} type="button" aria-pressed={windowFilter === item.value} onClick={() => { setWindowFilter(item.value); setPage(1); }} className={`h-6 cursor-pointer whitespace-nowrap rounded px-1.5 text-[10px] font-semibold transition-colors ${windowFilter === item.value ? "bg-white text-[#051647] shadow-xs dark:bg-white/10 dark:text-white" : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"}`}>{item.label}</button>
                ))}
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                <input type="checkbox" checked={noNegative} onChange={(event) => { setNoNegative(event.target.checked); setPage(1); }} className="h-3.5 w-3.5 cursor-pointer accent-[#002187] dark:accent-[#C4D600]" />
                Sem recusas/descadastro
              </label>
            </div>
            {summary && (
              <p className="break-words text-[10px] text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-slate-700 dark:text-slate-200">{summary.matched.toLocaleString("pt-BR")}</span> de {summary.replied.toLocaleString("pt-BR")} no filtro · <span className="font-semibold text-slate-700 dark:text-slate-200">{summary.eligible.toLocaleString("pt-BR")}</span> elegíveis
                {summary.optedOut > 0 && <> · {summary.optedOut} pediram para não receber</>}
                <span className="whitespace-nowrap"> · {summary.inside} dentro de 24h · {summary.outside} fora</span>
              </p>
            )}
          </section>
        )}
        {canResend && (
          <div className="space-y-1">
            <button
              type="button"
              disabled={loadingResend}
              onClick={() => void openResend()}
              title={replyFiltered || search ? "Novo disparo só para o recorte filtrado de quem respondeu" : "Novo disparo para todos que responderam a esta campanha"}
              className="inline-flex h-8 w-full min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#051647] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#002187] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#C4D600] dark:text-[#051647]"
            >
              {loadingResend ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : <Send className="h-3.5 w-3.5 shrink-0" />}
              <span className="truncate whitespace-nowrap">{replyFiltered || search ? `Novo disparo para o filtro${replying && summary ? ` (${summary.eligible.toLocaleString("pt-BR")})` : ""}` : "Novo disparo para quem respondeu"}</span>
            </button>
            {resendNote && <p role="status" className="break-words text-[10px] text-slate-500 dark:text-slate-400">{resendNote}</p>}
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {error ? (
          <p role="alert" className="p-4 text-xs font-medium text-[#9a3d12] dark:text-[#F7915E]">{error}</p>
        ) : rows === null ? (
          <div className="space-y-2 p-3" aria-busy="true">
            {Array.from({ length: 8 }, (_, index) => <div key={index} className="h-10 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/60" />)}
          </div>
        ) : rows.length === 0 ? (
          <p className="p-6 text-center text-xs text-slate-400">
            {search || status || replyFiltered ? "Nenhum destinatário com esse filtro." : live ? "Os destinatários aparecem aqui conforme as mensagens são enviadas." : "Nenhuma mensagem enviada neste disparo ainda."}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((row) => (
              <li key={row.id} className="flex items-start justify-between gap-3 px-3 py-2">
                <div className="min-w-0">
                  <p className="break-words text-xs font-semibold text-slate-800 dark:text-slate-100">{row.name || "Contato sem nome"}</p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">{phoneDisplay.show(row.phone, formatPhone)} · {formatDate(row.at)}</p>
                  {row.status === "failed" && row.failureReason && <p className="mt-0.5 line-clamp-2 text-[10px] text-red-600 dark:text-red-400" title={row.failureReason}>{row.failureReason}</p>}
                  {row.reply && (
                    <p className="mt-1 flex min-w-0 items-start gap-1 rounded-md bg-slate-50 px-2 py-1 text-[11px] text-slate-700 dark:bg-white/5 dark:text-slate-200">
                      <MessageCircleReply className="mt-0.5 h-3 w-3 shrink-0 text-[#002187] dark:text-[#C4D600]" />
                      <span className="min-w-0 whitespace-pre-line break-words">{row.reply}</span>
                    </p>
                  )}
                  {row.conversationId && (
                    <Link href={`/chat?c=${row.conversationId}`} className="mt-0.5 inline-flex cursor-pointer items-center gap-0.5 text-[10px] font-semibold text-[#002187] hover:underline dark:text-[#C4D600]">
                      Ver conversa<ArrowUpRight className="h-3 w-3" />
                    </Link>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_CLASS[row.status]}`}>{STATUS_LABEL[row.status]}</span>
                  {row.optedOut ? (
                    <span title="Pediu para não receber campanhas: fica fora do novo disparo" className="inline-flex items-center gap-0.5 whitespace-nowrap rounded-full bg-[#F7915E]/15 px-1.5 py-0.5 text-[9px] font-semibold text-[#9a3d12] dark:text-[#F7915E]"><X className="h-2.5 w-2.5" />Sem campanhas</span>
                  ) : row.window && (
                    <span title={row.window === "inside" ? "Última mensagem há menos de 24h: livre ou modelo" : "Última mensagem há 24h ou mais: só modelo"} className={`inline-flex items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${row.window === "inside" ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300" : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"}`}><Clock3 className="h-2.5 w-2.5" />{row.window === "inside" ? "< 24h" : "Só modelo"}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-between border-t border-slate-100 px-3 py-2 text-[10px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
        <span>Página {Math.min(page, pages)} de {pages}</span>
        <div className="flex gap-1">
          <button type="button" aria-label="Página anterior" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className="grid h-7 w-7 place-items-center rounded-md border border-slate-200 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 cursor-pointer"><ChevronLeft className="h-3.5 w-3.5" /></button>
          <button type="button" aria-label="Próxima página" disabled={page >= pages} onClick={() => setPage((value) => Math.min(pages, value + 1))} className="grid h-7 w-7 place-items-center rounded-md border border-slate-200 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 cursor-pointer"><ChevronRight className="h-3.5 w-3.5" /></button>
        </div>
      </div>
      {resend && campaignName && (
        <BulkSendMessageDialog
          title="Novo disparo para quem respondeu"
          stageName={`Respostas: ${campaignName}`.slice(0, 120)}
          recipients={resend}
          windowRule
          sourceCampaignId={campaignId}
          onClose={() => setResend(null)}
        />
      )}
    </div>
  );
}
