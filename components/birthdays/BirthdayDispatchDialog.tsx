"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, BarChart3, CheckCheck, Clock, Eye, MessageCircleReply, Receipt, Search, Send, Users, XCircle, type LucideIcon } from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { CampaignMetricsPanel } from "@/components/CampaignMetricsPanel";
import { formatPhone } from "@/lib/chat/phone";
import type { BirthdayDispatch, BirthdayRecipient, BirthdayRecipientStatus } from "@/lib/birthdays-db";

const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const int = (value: number) => value.toLocaleString("pt-BR");
const when = (value: string | null) => (value ? new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }) : "—");
const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—");
const CATEGORY_LABEL: Record<string, string> = { MARKETING: "Marketing", UTILITY: "Utilidade", AUTHENTICATION: "Autenticação" };
const POLL_MS = 5_000;
const PAGE = 50;

const STATUS: Record<BirthdayRecipientStatus, { label: string; style: string }> = {
  replied: { label: "Respondeu", style: "bg-[#C4D600]/25 text-[#3f4500] dark:bg-[#C4D600]/15 dark:text-[#C4D600]" },
  read: { label: "Lida", style: "bg-[#002187]/10 text-[#002187] dark:bg-[#002187]/40 dark:text-blue-200" },
  delivered: { label: "Entregue", style: "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300" },
  sent: { label: "Enviada", style: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200" },
  pending: { label: "Na fila", style: "bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300" },
  failed: { label: "Falha", style: "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300" },
  cancelled: { label: "Cancelado", style: "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400" },
};

type Filter = "all" | "replied" | "read" | "delivered" | "notDelivered" | "failed";
/** Filtros cumulativos, como o funil: quem respondeu também leu e recebeu. */
const FILTERS: { id: Filter; label: string; match: (status: BirthdayRecipientStatus) => boolean }[] = [
  { id: "all", label: "Todos", match: () => true },
  { id: "delivered", label: "Entregues", match: (status) => ["delivered", "read", "replied"].includes(status) },
  { id: "read", label: "Lidas", match: (status) => ["read", "replied"].includes(status) },
  { id: "replied", label: "Responderam", match: (status) => status === "replied" },
  { id: "notDelivered", label: "Sem entrega", match: (status) => ["sent", "pending"].includes(status) },
  { id: "failed", label: "Falhas", match: (status) => status === "failed" || status === "cancelled" },
];

type Detail = { dispatch: BirthdayDispatch; recipients: BirthdayRecipient[] };

function Metric({ icon: Icon, label, value, hint, tone = "text-[#051647] dark:text-white" }: { icon: LucideIcon; label: string; value: string; hint?: string; tone?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-2.5 dark:border-white/10 dark:bg-white/[0.03]">
      <p className="flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400"><Icon className="h-3 w-3 shrink-0 text-[#F7915E]" /><span className="truncate">{label}</span></p>
      <p className={`mt-0.5 break-words text-base font-extrabold tabular-nums ${tone}`}>{value}</p>
      {hint && <p className="break-words text-[10px] text-slate-400">{hint}</p>}
    </div>
  );
}

function Person({ person }: { person: BirthdayRecipient }) {
  const status = STATUS[person.status];
  const timeline = [
    person.sentAt && `Enviada ${when(person.sentAt)}`,
    person.deliveredAt && `entregue ${when(person.deliveredAt)}`,
    person.readAt && `lida ${when(person.readAt)}`,
    person.repliedAt && `respondeu ${when(person.repliedAt)}`,
  ].filter(Boolean).join(" · ");
  return (
    <li className="min-w-0 space-y-1.5 px-3 py-2.5 sm:px-4">
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold text-slate-900 dark:text-white">{person.name}</p>
          <p className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">{formatPhone(person.phone)}</p>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${status.style}`}>{status.label}</span>
      </div>
      {timeline && <p className="break-words text-[10px] text-slate-400 dark:text-slate-500">{timeline}</p>}
      {person.error && (
        <p className="flex min-w-0 items-start gap-1 break-words text-[11px] text-red-600 dark:text-red-400"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /><span className="min-w-0">{person.error}</span></p>
      )}
      {person.reply && (
        <p className="flex min-w-0 items-start gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 dark:bg-white/5 dark:text-slate-200">
          <MessageCircleReply className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#002187] dark:text-[#C4D600]" />
          <span className="min-w-0 whitespace-pre-line break-words">{person.reply}</span>
        </p>
      )}
      {person.conversationId && (
        <Link href={`/chat?c=${person.conversationId}`} className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-[#002187] hover:underline dark:text-[#C4D600]">
          Ver conversa<ArrowUpRight className="h-3 w-3" />
        </Link>
      )}
    </li>
  );
}

/** Detalhe de um disparo de aniversário: métricas, custo, pessoas alcançadas (status e resposta) e vendas (padrão de /campanhas). */
export function BirthdayDispatchDialog({ dispatchId, onClose }: { dispatchId: string; onClose: () => void }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"pessoas" | "vendas">("pessoas");
  const [term, setTerm] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [visible, setVisible] = useState(PAGE);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const load = async () => {
      try {
        const response = await fetch(`/api/aniversariantes/disparos/${encodeURIComponent(dispatchId)}`, { cache: "no-store" });
        const body = (await response.json().catch(() => null)) as { data?: Detail; error?: string } | null;
        if (cancelled) return;
        if (!response.ok || !body?.data) {
          setError(body?.error ?? "Não foi possível carregar o disparo.");
          return;
        }
        setError("");
        setDetail(body.data);
        // Ainda enviando: atualiza sozinho.
        if (body.data.dispatch.status === "running") timer = setTimeout(load, POLL_MS);
      } catch {
        if (!cancelled) setError("Não foi possível carregar o disparo.");
      }
    };
    void load();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [dispatchId]);

  const recipients = useMemo(() => detail?.recipients ?? [], [detail]);
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((item) => [item.id, recipients.filter((person) => item.match(person.status)).length])) as Record<Filter, number>, [recipients]);
  const filtered = useMemo(() => {
    const query = term.trim().toLowerCase();
    const digits = query.replace(/\D/g, "");
    const match = FILTERS.find((item) => item.id === filter)!.match;
    return recipients.filter((person) => match(person.status) && (!query
      || person.name.toLowerCase().includes(query)
      || (digits.length >= 3 && person.phone.replace(/\D/g, "").includes(digits))
      || (person.reply ?? "").toLowerCase().includes(query)));
  }, [recipients, term, filter]);

  const dispatch = detail?.dispatch;
  const category = dispatch?.templateCategory ? CATEGORY_LABEL[dispatch.templateCategory.toUpperCase()] ?? dispatch.templateCategory : null;

  return (
    <EntityDialog
      titleId="birthday-dispatch-details"
      title={dispatch ? dispatch.name : "Disparo de aniversário"}
      description={dispatch ? `${when(dispatch.createdAt)}${dispatch.userName ? ` · ${dispatch.userName}` : ""} · ${dispatch.templateName ?? "Mensagem livre"}${category ? ` (${category})` : ""}` : "Carregando..."}
      onClose={onClose}
      size="panel"
    >
      {!detail ? (
        error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">{error}</p>
          : <div className="flex flex-1 items-center justify-center py-14"><LoadingSpinner label="Carregando disparo..." /></div>
      ) : (
        <div className="custom-scrollbar flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
          <section aria-label="Métricas do disparo" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <Metric icon={Users} label="Destinatários" value={int(dispatch!.total)} hint={dispatch!.pending ? `${int(dispatch!.pending)} na fila` : undefined} />
            <Metric icon={Send} label="Enviadas" value={int(dispatch!.sent)} hint={pct(dispatch!.sent, dispatch!.total)} />
            <Metric icon={CheckCheck} label="Entregues" value={int(dispatch!.delivered)} hint={`${pct(dispatch!.delivered, dispatch!.sent)} das enviadas`} />
            <Metric icon={Eye} label="Lidas" value={int(dispatch!.read)} hint={`${pct(dispatch!.read, dispatch!.delivered)} das entregues`} />
            <Metric icon={MessageCircleReply} label="Respostas" value={int(dispatch!.replied)} hint={`${pct(dispatch!.replied, dispatch!.delivered)} das entregues`} />
            <Metric icon={XCircle} label="Falhas" value={int(dispatch!.failed)} tone={dispatch!.failed ? "text-red-600 dark:text-red-400" : undefined} hint={counts.failed > dispatch!.failed ? `${int(counts.failed - dispatch!.failed)} cancelado(s)` : undefined} />
          </section>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:bg-white/5 dark:text-slate-300">
            <Receipt className="h-3.5 w-3.5 shrink-0 text-[#F7915E]" />
            <span>Custo real <b className="text-[#051647] dark:text-white">{brl(dispatch!.cost.real)}</b></span>
            <span className="text-slate-400">·</span>
            <span>estimado {brl(dispatch!.cost.estimated)}</span>
            <span className="text-slate-400">·</span>
            <span>{dispatch!.cost.unit > 0 ? `${brl(dispatch!.cost.unit)} por mensagem entregue` : "mensagem sem cobrança"}</span>
          </p>

          <div role="tablist" aria-label="Detalhes do disparo" className="flex shrink-0 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/5">
            {([["pessoas", "Pessoas", Users], ["vendas", "Vendas e retorno", BarChart3]] as const).map(([id, label, Icon]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors sm:flex-none sm:px-3.5 ${tab === id ? "bg-white text-[#051647] shadow-xs dark:bg-[#051647] dark:text-white" : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"}`}>
                <Icon className="h-3.5 w-3.5 shrink-0" />{label}
              </button>
            ))}
          </div>

          {tab === "vendas" ? (
            <CampaignMetricsPanel type="bulk" id={dispatch!.id} />
          ) : (
            <section className="flex min-w-0 flex-col gap-2" aria-label="Pessoas do disparo">
              <label className="relative block">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input type="search" value={term} onChange={(event) => { setTerm(event.target.value); setVisible(PAGE); }} placeholder="Buscar por nome, telefone ou resposta" aria-label="Buscar pessoas do disparo" className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#002187] dark:border-white/10 dark:bg-white/5 dark:text-white dark:focus:border-[#C4D600]" />
              </label>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Filtrar por situação">
                {FILTERS.map((item) => (
                  <button key={item.id} type="button" role="radio" aria-checked={filter === item.id} onClick={() => { setFilter(item.id); setVisible(PAGE); }} className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold transition-colors ${filter === item.id ? "border-[#051647] bg-[#051647] text-white dark:border-[#C4D600] dark:bg-[#C4D600] dark:text-[#051647]" : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5"}`}>
                    {item.label}<span className="tabular-nums opacity-70">{int(counts[item.id])}</span>
                  </button>
                ))}
              </div>
              {filtered.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center dark:border-white/10">
                  <Clock className="mx-auto h-5 w-5 text-slate-400" />
                  <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">Ninguém encontrado</p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Troque o filtro ou a busca.</p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-white/5 dark:border-white/10">
                  {filtered.slice(0, visible).map((person) => <Person key={`${person.contactId}-${person.phone}`} person={person} />)}
                </ul>
              )}
              {visible < filtered.length && (
                <button type="button" onClick={() => setVisible((count) => count + PAGE)} className="h-9 w-full cursor-pointer rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5">
                  Mostrar mais ({int(filtered.length - visible)} restantes)
                </button>
              )}
            </section>
          )}
        </div>
      )}
    </EntityDialog>
  );
}
