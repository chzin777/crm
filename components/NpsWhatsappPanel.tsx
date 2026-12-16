"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Award, Bot, CheckCheck, Clock, Eye, Globe, Headphones, LayoutGrid, MessageCircle, MessageCircleHeart, MessageSquareText, PhoneOff, Search, Send, ShoppingBag, Star, Store, UserRound, Users, type LucideIcon } from "lucide-react";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { NPS_BANDS, NPS_BAND_BADGE, npsBand, type NpsBand, type NpsMetrics } from "@/lib/nps-scale";
import { type FailureReason, type FunnelCounts, type ScoreView } from "@/lib/nps-funnel";
import { NpsFailuresDialog } from "@/components/nps/NpsFailuresDialog";
import { isNegative, needsContact, sortForRecovery } from "@/lib/nps-recovery";
import { NPS_SEGMENTS, type NpsSegmentId } from "@/lib/nps-segments";
import { usePhoneDisplay } from "@/hooks/usePhoneDisplay";

type Period = "today" | "7d" | "30d" | "90d";
type Tab = "geral" | NpsSegmentId;
type Ranked = NpsMetrics & { name: string };
type SegmentFunnel = FunnelCounts & { segment: NpsSegmentId; failures: FailureReason[] };
type Answer = {
  id: string; score: number; comment: string | null; answeredAt: string; surveyType: string; source: string; orderKey: string | null; store: string | null; seller: string | null;
  contact: { name: string }; attendant: { name: string; isAi: boolean } | null; queue: { name: string } | null;
  segment: NpsSegmentId | null; customerKind: "cliente" | "lead"; conversationId: string | null; phone: string | null;
  /** Primeira mensagem da equipe depois da nota (só avaliações negativas). */
  contactedAt: string | null; contactedBy: string | null;
};

type Report = {
  view: ScoreView;
  segment: NpsSegmentId | null;
  summary: { sent: number; answered: number; customers: number; responseRate: number; average: number | null; sum: number; nps: number | null; promoters: number; neutral: number; detractors: number; promotersCount: number; neutralCount: number; detractorsCount: number; withComment: number };
  bySegment: (NpsMetrics & { segment: NpsSegmentId; sent: number; answered: number; responseRate: number })[];
  funnel: { total: FunnelCounts; bySegment: SegmentFunnel[]; failures: FailureReason[] };
  distribution: { score: number; count: number }[];
  latest: Answer[];
  stores: Ranked[];
  people: Ranked[];
  customers: { contactId: string; name: string; note1: number | null; note2: number | null; composite: number; note1Pending: boolean; note2Pending: boolean; lastAnsweredAt: string }[];
  attendants: { id: string; name: string }[];
  storeOptions: string[];
};

const VIEWS: { id: ScoreView; label: string; hint: string }[] = [
  { id: "composite", label: "Média consolidada", hint: "média do cliente: (Nota 1 + Nota 2) / 2, ou a nota respondida" },
  { id: "note1", label: "Somente Nota 1", hint: "só as pesquisas de atendimento e de 30 minutos" },
  { id: "note2", label: "Somente Nota 2", hint: "só a pesquisa de 30 dias (produto)" },
];

const PERIODS: { id: Period; label: string }[] = [
  { id: "today", label: "Hoje" },
  { id: "7d", label: "7 dias" },
  { id: "30d", label: "30 dias" },
  { id: "90d", label: "90 dias" },
];

const SEGMENT_ICON: Record<NpsSegmentId, LucideIcon> = { atendimento: Headphones, pedido: ShoppingBag, adaptacao: Clock, site: Globe };
const segmentInfo = (id: NpsSegmentId | null) => NPS_SEGMENTS.find((item) => item.id === id);

const BAR: Record<NpsBand, string> = { detractor: "bg-red-500", neutral: "bg-amber-400", promoter: "bg-emerald-500" };
const card = "rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#07194f]";
const segmentButton = (active: boolean) => `h-8 cursor-pointer whitespace-nowrap rounded-md px-3 text-xs font-semibold transition-colors ${active ? "bg-[#C4D600] text-[#051647]" : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"}`;
const number = (value: number | null | undefined, digits = 1) => (value === null || value === undefined ? "—" : value.toLocaleString("pt-BR", { maximumFractionDigits: digits }));
const npsTone = (nps: number | null) => (nps === null ? "" : nps >= 50 ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" : nps >= 0 ? "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" : "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300");
const when = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

/** Nota com a cor da faixa: vermelha (0 a 6), âmbar (7 e 8) e verde (9 e 10). */
export function NpsScoreBadge({ score }: { score: number }) {
  const band = npsBand(score);
  return <span title={NPS_BANDS[band].label} className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${NPS_BAND_BADGE[band]}`}><Star className="h-3 w-3 fill-current" />{score.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}</span>;
}

function Metric({ icon: Icon, label, value, detail }: { icon: LucideIcon; label: string; value: string; detail: string }) {
  return (
    <article className={card}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{value}</p>
          <p className="mt-1 break-words text-[10px] text-slate-400">{detail}</p>
        </div>
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#C4D600]/20 text-[#051647] dark:bg-[#C4D600]/15 dark:text-[#C4D600]"><Icon className="h-4 w-4" /></span>
      </div>
    </article>
  );
}

/** Funil de envio de uma pesquisa: enviadas → recebidas → lidas, e falhas com o motivo no tooltip. */
function FunnelCard({ title, detail, counts, failures }: { title: string; detail: string; counts: FunnelCounts; failures?: { reason: string; count: number }[] }) {
  const tip = failures?.length ? failures.map((item) => `${item.count}× ${item.reason}`).join("\n") : counts.failed ? "Motivos no detalhe de cada envio" : "Nenhuma falha";
  const steps: { icon: LucideIcon; label: string; value: number; extra: string; tone: string; title?: string }[] = [
    { icon: Send, label: "Enviadas", value: counts.sent, extra: "aceitas pela Meta", tone: "text-[#002187] dark:text-[#C4D600]" },
    { icon: CheckCheck, label: "Recebidas", value: counts.delivered, extra: counts.deliveryRate === null ? "—" : `${number(counts.deliveryRate)}% entregues`, tone: "text-slate-700 dark:text-slate-200" },
    { icon: Eye, label: "Lidas", value: counts.read, extra: counts.readRate === null ? "—" : `${number(counts.readRate)}% lidas`, tone: "text-emerald-600 dark:text-emerald-300" },
    { icon: AlertTriangle, label: "Falhas", value: counts.failed, extra: counts.failed ? "passe o mouse: motivo" : "nenhuma", tone: counts.failed ? "text-red-600 dark:text-red-300" : "text-slate-400", title: tip },
  ];
  return (
    <article className={card}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-xs font-bold uppercase text-slate-500 dark:text-slate-400">{title}</h3>
        <span className="text-[10px] text-slate-400">{detail}</span>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {steps.map((step) => (
          <div key={step.label} title={step.title} className={`min-w-0 rounded-lg bg-slate-50 p-2 dark:bg-slate-800/60 ${step.title ? "cursor-help" : ""}`}>
            <dt className="flex items-center gap-1 text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400"><step.icon className={`h-3 w-3 shrink-0 ${step.tone}`} />{step.label}</dt>
            <dd className={`mt-1 text-xl font-bold tabular-nums ${step.tone}`}>{step.value.toLocaleString("pt-BR")}</dd>
            <dd className="break-words text-[10px] text-slate-400">{step.extra}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

function NoteCell({ value, pending }: { value: number | null; pending: boolean }) {
  if (value !== null) return <NpsScoreBadge score={value} />;
  return pending ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">Aguardando</span> : <span className="text-slate-400">—</span>;
}

function Ranking({ icon: Icon, title, rows, empty }: { icon: LucideIcon; title: string; rows: Ranked[]; empty: string }) {
  return (
    <article className={card}>
      <h3 className="mb-3 flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white"><Icon className="h-3.5 w-3.5 text-[#002187] dark:text-[#C4D600]" />{title}</h3>
      {rows.length === 0 ? <p className="text-xs text-slate-400">{empty}</p> : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li key={row.name} className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
              <span className="flex min-w-0 items-center gap-1 break-words text-slate-700 dark:text-slate-200">{row.name === "Assistente IA" && <Bot className="h-3.5 w-3.5 shrink-0" />}{row.name}</span>
              <span className="flex shrink-0 items-center gap-2 tabular-nums text-slate-500 dark:text-slate-400">
                <span>{row.count} resp. · média {number(row.average)}</span>
                <span className={`rounded-md px-1.5 py-0.5 font-bold ${npsTone(row.nps)}`}>NPS {number(row.nps, 0)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

/** Contexto de uma resposta: recorte, cliente/lead, pedido ou conversa, loja e atendente/vendedor. */
function AnswerContext({ item, showSegment }: { item: Answer; showSegment: boolean }) {
  const info = segmentInfo(item.segment);
  const person = item.attendant?.name ?? item.seller ?? item.queue?.name;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[10px]">
      {showSegment && info && <span className="rounded-full bg-[#002187]/10 px-2 py-0.5 font-semibold text-[#002187] dark:bg-[#C4D600]/15 dark:text-[#C4D600]">{info.label}</span>}
      {item.segment === "atendimento" && (
        <span className={`rounded-full px-2 py-0.5 font-semibold ${item.customerKind === "cliente" ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" : "bg-[#F7915E]/15 text-[#9a3d12] dark:text-[#F7915E]"}`}>{item.customerKind === "cliente" ? "Cliente" : "Lead (sem compra)"}</span>
      )}
      {item.orderKey && <span className="text-slate-500 dark:text-slate-400">Pedido {item.orderKey}</span>}
      {(item.store || person) && (
        <span className="inline-flex min-w-0 items-center gap-1 break-words text-slate-500 dark:text-slate-400">{item.attendant?.isAi && <Bot aria-label="Inteligência artificial" className="h-3 w-3 shrink-0" />}{[item.store, person].filter(Boolean).join(" · ")}</span>
      )}
    </div>
  );
}

/** Abre a conversa do cliente; nas negativas sem contato vira o botão principal da linha. */
function ConversationButton({ item }: { item: Answer }) {
  if (!item.conversationId) return <span className="text-[11px] text-slate-400">Sem conversa</span>;
  const urgent = needsContact(item);
  return (
    <Link
      href={`/chat?c=${item.conversationId}`}
      aria-label={`Ver conversa com ${item.contact.name}`}
      className={`inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors ${urgent ? "bg-red-600 text-white shadow-sm hover:bg-red-700" : "border border-slate-200 bg-white text-[#002187] hover:border-[#002187] dark:border-slate-700 dark:bg-transparent dark:text-[#C4D600] dark:hover:border-[#C4D600]"}`}
    >
      <MessageCircle className="h-4 w-4" />Ver conversa
    </Link>
  );
}

/** Motivo da nota em destaque nas negativas; sem comentário, orienta a perguntar. */
function AnswerReason({ item }: { item: Answer }) {
  if (!isNegative(item)) return item.comment ? <p className="whitespace-pre-line break-words">{item.comment}</p> : <span className="text-slate-400">—</span>;
  return item.comment
    ? <p className="whitespace-pre-line break-words border-l-2 border-red-500 pl-2 font-semibold text-slate-900 dark:text-white">{item.comment}</p>
    : <p className="text-slate-600 dark:text-slate-300">Não disse o motivo.{needsContact(item) ? " Abra a conversa e pergunte." : ""}</p>;
}

/** Situação da recuperação de uma avaliação negativa. */
function RecoveryStatus({ item }: { item: Answer }) {
  if (!isNegative(item)) return null;
  return item.contactedAt
    ? <p className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"><CheckCheck className="h-3 w-3 shrink-0" />Contatado em {when(item.contactedAt)}{item.contactedBy ? ` por ${item.contactedBy}` : ""}</p>
    : <p className="inline-flex items-center gap-1 text-[10px] font-semibold text-red-700 dark:text-red-300"><AlertTriangle className="h-3 w-3 shrink-0" />Aguardando contato</p>;
}

type AnswerFilter = "" | "pending" | NpsBand;
const matchesFilter = (item: Answer, filter: AnswerFilter) => !filter || (filter === "pending" ? needsContact(item) : npsBand(item.score) === filter);

const BAND_FILTERS: { id: AnswerFilter; label: string }[] = [
  { id: "", label: "Todas" },
  { id: "pending", label: "Negativas sem contato" },
  { id: "promoter", label: "Promotores" },
  { id: "neutral", label: "Neutros" },
  { id: "detractor", label: "Detratores" },
];

/** Respostas do recorte com filtro por faixa e busca; tabela no desktop e cartões no celular. */
function AnswersList({ items, showSegment }: { items: Answer[]; showSegment: boolean }) {
  const phoneDisplay = usePhoneDisplay();
  const [band, setBand] = useState<AnswerFilter>("");
  const [term, setTerm] = useState("");
  const filtered = useMemo(() => {
    const query = term.trim().toLowerCase();
    const digits = query.replace(/\D/g, "");
    return sortForRecovery(items).filter((item) => matchesFilter(item, band) && (!query
      || item.contact.name.toLowerCase().includes(query)
      || (item.comment ?? "").toLowerCase().includes(query)
      || (item.orderKey ?? "").toLowerCase().includes(query)
      || (digits.length >= 3 && (item.phone ?? "").includes(digits))));
  }, [items, band, term]);
  const counts = useMemo(() => Object.fromEntries(BAND_FILTERS.map((item) => [item.id, items.filter((answer) => matchesFilter(answer, item.id)).length])), [items]);

  return (
    <article className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-[#07194f]">
      <div className="space-y-2 border-b border-slate-100 p-4 dark:border-slate-800">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-xs font-bold text-slate-900 dark:text-white">Últimas avaliações</h3>
          <span className="text-[10px] text-slate-400">{filtered.length} de {items.length}</span>
        </div>
        {counts.pending > 0 && (
          <p className="flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-300">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            {counts.pending === 1 ? "1 avaliação negativa espera contato da equipe." : `${counts.pending} avaliações negativas esperam contato da equipe.`}
          </p>
        )}
        <label className="relative block">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input type="search" value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Buscar cliente, telefone, pedido ou comentário" aria-label="Buscar avaliações" className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 text-xs text-slate-900 outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]" />
        </label>
        <div role="radiogroup" aria-label="Filtrar por faixa de nota" className="flex flex-wrap gap-1">
          {BAND_FILTERS.map((item) => (
            <button key={item.id || "all"} type="button" role="radio" aria-checked={band === item.id} onClick={() => setBand(item.id)} className={`h-7 cursor-pointer rounded-md px-2 text-[11px] font-semibold transition-colors ${band === item.id ? "bg-[#051647] text-white dark:bg-[#C4D600] dark:text-[#051647]" : "bg-slate-100 text-slate-500 hover:text-slate-800 dark:bg-slate-800 dark:text-slate-400 dark:hover:text-white"}`}>
              {item.label} <span className="tabular-nums opacity-70">{counts[item.id]}</span>
            </button>
          ))}
        </div>
      </div>
      {filtered.length === 0 ? (
        <p className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">{items.length ? "Nenhuma avaliação com esse filtro." : "Nenhuma avaliação neste período."}</p>
      ) : (
        <>
          <ul className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto md:hidden dark:divide-slate-800">
            {filtered.map((item) => (
              <li key={item.id} className={`min-w-0 space-y-1.5 px-4 py-3 ${needsContact(item) ? "nps-alert-row shadow-[inset_4px_0_0_#dc2626]" : ""}`}>
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold text-slate-900 dark:text-white">{item.contact.name}</p>
                    <p className="text-[10px] tabular-nums text-slate-400">{when(item.answeredAt)}{item.phone ? ` · ${phoneDisplay.show(item.phone)}` : ""}</p>
                  </div>
                  <NpsScoreBadge score={item.score} />
                </div>
                {(item.comment || isNegative(item)) && <div className="text-xs text-slate-600 dark:text-slate-300"><AnswerReason item={item} /></div>}
                <AnswerContext item={item} showSegment={showSegment} />
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1"><RecoveryStatus item={item} /><ConversationButton item={item} /></div>
              </li>
            ))}
          </ul>
          <div className="hidden max-h-[28rem] overflow-auto md:block">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="sticky top-0 z-10 bg-white text-slate-500 dark:bg-[#07194f] dark:text-slate-400">
                <tr>{["Data/Hora", "Cliente", "Nota", "Motivo", "Contexto", "Conversa"].map((title) => <th key={title} scope="col" className="px-4 py-2 font-semibold">{title}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((item) => (
                  <tr key={item.id} className={`align-top text-slate-700 dark:text-slate-200 ${needsContact(item) ? "nps-alert-row" : ""}`}>
                    <td className={`whitespace-nowrap px-4 py-2 tabular-nums ${needsContact(item) ? "shadow-[inset_4px_0_0_#dc2626]" : ""}`}>{when(item.answeredAt)}</td>
                    <td className="px-4 py-2"><p className="font-medium">{item.contact.name}</p>{item.phone && <p className="text-[10px] tabular-nums text-slate-400">{phoneDisplay.show(item.phone)}</p>}</td>
                    <td className="px-4 py-2"><NpsScoreBadge score={item.score} /></td>
                    <td className="max-w-xs space-y-1 px-4 py-2"><AnswerReason item={item} /><RecoveryStatus item={item} /></td>
                    <td className="max-w-[18rem] px-4 py-2"><AnswerContext item={item} showSegment={showSegment} /></td>
                    <td className="px-4 py-2"><ConversationButton item={item} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </article>
  );
}

/**
 * Painel de NPS no WhatsApp separado por gatilho: Visão geral (comparativo e média por cliente) e uma aba para cada
 * recorte (Atendimento, 30 min após o pedido, 30 dias após a compra), cada uma com os próprios números e respostas.
 */
export function NpsWhatsappPanel() {
  const [tab, setTab] = useState<Tab>("geral");
  const [period, setPeriod] = useState<Period>("30d");
  const [view, setView] = useState<ScoreView>("composite");
  const [attendantId, setAttendantId] = useState("");
  const [store, setStore] = useState("");
  const [loaded, setLoaded] = useState<{ query: string; report: Report | null; error: string } | null>(null);
  // Modal de números com falha: key vazia = todos os motivos.
  const [failureGroup, setFailureGroup] = useState<{ key: string; title: string; hint?: string } | null>(null);
  const segment = tab === "geral" ? null : tab;
  // Pesquisa de atendimento não tem loja (vem do chat): o filtro de loja não se aplica.
  const storeFilter = segment === "atendimento" ? "" : store;
  const query = new URLSearchParams({ period, view, ...(segment ? { segment } : {}), ...(attendantId ? { attendantId } : {}), ...(storeFilter ? { store: storeFilter } : {}) }).toString();
  const viewHint = VIEWS.find((item) => item.id === view)?.hint ?? "";

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/nps/whatsapp?${query}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const result = (await response.json()) as Report & { error?: string };
        if (!response.ok) throw new Error(result.error || "Não foi possível carregar as avaliações.");
        setLoaded({ query, report: result, error: "" });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setLoaded({ query, report: null, error: error instanceof Error ? error.message : "Não foi possível carregar as avaliações." });
      });
    return () => controller.abort();
  }, [query]);

  const loading = loaded?.query !== query;
  const report = loaded?.report ?? null;
  const summary = report?.summary;
  const highest = Math.max(1, ...(report?.distribution.map((item) => item.count) ?? []));
  const info = segmentInfo(segment);
  const answeredOf = (id: NpsSegmentId) => report?.bySegment.find((item) => item.segment === id)?.answered;
  const tabs: { id: Tab; label: string; icon: LucideIcon; count?: number }[] = [
    { id: "geral", label: "Visão geral", icon: LayoutGrid },
    ...NPS_SEGMENTS.map((item) => ({ id: item.id as Tab, label: item.label, icon: SEGMENT_ICON[item.id], count: answeredOf(item.id) })),
  ];
  const segmentFunnel = segment ? report?.funnel.bySegment.find((item) => item.segment === segment) : undefined;

  return (
    <section aria-label="Pesquisas de NPS no WhatsApp" className="space-y-4">
      <div>
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">NPS no WhatsApp (0 a 10)</h2>
        <p className="mt-1 text-[11px] text-slate-400">Cada pesquisa tem o seu gatilho e os seus números. 0 a 6 baixa, 7 e 8 boa, 9 e 10 excelente.</p>
      </div>

      <div role="tablist" aria-label="Tipo de pesquisa NPS" className="custom-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {tabs.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)} className={`inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${tab === item.id ? "border-[#051647] bg-[#051647] text-white dark:border-[#C4D600] dark:bg-[#C4D600] dark:text-[#051647]" : "border-slate-200 bg-white text-slate-600 hover:border-[#002187] hover:text-[#002187] dark:border-slate-700 dark:bg-transparent dark:text-slate-300 dark:hover:border-[#C4D600] dark:hover:text-[#C4D600]"}`}>
            <item.icon className="h-3.5 w-3.5 shrink-0" />{item.label}
            {item.count !== undefined && <span className="rounded-full bg-black/10 px-1.5 text-[10px] tabular-nums dark:bg-white/15">{item.count}</span>}
          </button>
        ))}
      </div>

      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 lg:flex-row lg:items-center dark:border-slate-800 dark:bg-white/[0.03]">
        <p className="min-w-0 break-words text-[11px] text-slate-600 dark:text-slate-300">
          {info ? <><b className="text-slate-900 dark:text-white">{info.trigger}.</b> {info.description}</> : <>Comparativo das pesquisas e média por cliente. <b className="text-slate-900 dark:text-white">Nota 1</b> = atendimento ou 30 min após o pedido; <b className="text-slate-900 dark:text-white">Nota 2</b> = 30 dias após a compra.</>}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Período" className="inline-flex max-w-full overflow-x-auto rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-transparent">
            {PERIODS.map((item) => <button key={item.id} type="button" aria-pressed={period === item.id} onClick={() => setPeriod(item.id)} className={segmentButton(period === item.id)}>{item.label}</button>)}
          </div>
          {tab === "geral" && (
            <div role="group" aria-label="Base dos indicadores" className="inline-flex max-w-full overflow-x-auto rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-transparent">
              {VIEWS.map((item) => <button key={item.id} type="button" title={item.hint} aria-pressed={view === item.id} onClick={() => setView(item.id)} className={segmentButton(view === item.id)}>{item.label}</button>)}
            </div>
          )}
          <select aria-label="Atendente" value={attendantId} onChange={(event) => setAttendantId(event.target.value)} className="h-9 max-w-full cursor-pointer rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <option value="">Todos os atendentes</option>
            <option value="ai">Somente IA</option>
            <option value="human">Atendentes humanos</option>
            {report?.attendants.map((attendant) => <option key={attendant.id} value={attendant.id}>{attendant.name}</option>)}
          </select>
          {segment !== "atendimento" && (report?.storeOptions.length ?? 0) > 0 && (
            <select aria-label="Loja" value={store} onChange={(event) => setStore(event.target.value)} className="h-9 max-w-full cursor-pointer rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <option value="">Todas as lojas</option>
              {report?.storeOptions.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          )}
        </div>
      </div>

      {loaded?.error && !loading && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{loaded.error}</p>}

      {loading && !report ? (
        <div className="grid min-h-40 place-items-center"><LoadingSpinner label="Carregando avaliações..." /></div>
      ) : summary && report && (
        <div className={`space-y-4 transition-opacity ${loading ? "opacity-60" : ""}`}>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric icon={Award} label={info ? `Score NPS · ${info.label}` : "Score NPS"} value={number(summary.nps, 0)} detail={`${summary.promotersCount} promotores (${summary.promoters}%) · ${summary.neutralCount} neutros (${summary.neutral}%) · ${summary.detractorsCount} detratores (${summary.detractors}%)`} />
            <Metric icon={Star} label="Média" value={summary.average === null ? "—" : `${number(summary.average)}/10`} detail={info ? `${summary.answered} respostas nesta pesquisa` : `${summary.customers} clientes · ${viewHint}`} />
            <Metric icon={MessageCircleHeart} label="Taxa de resposta" value={summary.sent ? `${summary.responseRate}%` : "—"} detail={`${summary.answered} respondidas de ${summary.sent} enviadas`} />
            <Metric icon={MessageSquareText} label="Com comentário" value={String(summary.withComment)} detail="respostas que deixaram um comentário" />
          </div>

          {tab === "geral" && (
            <div className="space-y-3">
              <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white"><LayoutGrid className="h-3.5 w-3.5 text-[#002187] dark:text-[#C4D600]" />Por tipo de pesquisa</h3>
              <div className="grid gap-3 md:grid-cols-3">
                {report.bySegment.map((item) => {
                  const own = segmentInfo(item.segment)!;
                  const Icon = SEGMENT_ICON[item.segment];
                  return (
                    <button key={item.segment} type="button" onClick={() => setTab(item.segment)} className={`${card} cursor-pointer text-left transition-shadow hover:shadow-md`}>
                      <div className="flex min-w-0 items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase text-slate-600 dark:text-slate-300"><Icon className="h-3.5 w-3.5 shrink-0 text-[#002187] dark:text-[#C4D600]" />{own.label}</h4>
                          <p className="mt-0.5 text-[10px] text-slate-400">{own.trigger}</p>
                        </div>
                        <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold ${npsTone(item.nps)}`}>NPS {number(item.nps, 0)}</span>
                      </div>
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">média {number(item.average)} · {item.answered} de {item.sent} respondidas ({item.responseRate}%)</p>
                      <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <span className="bg-emerald-500" style={{ width: `${item.count ? (item.promoters / item.count) * 100 : 0}%` }} />
                        <span className="bg-amber-400" style={{ width: `${item.count ? (item.neutrals / item.count) * 100 : 0}%` }} />
                        <span className="bg-red-500" style={{ width: `${item.count ? (item.detractors / item.count) * 100 : 0}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-3">
            <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white"><Send className="h-3.5 w-3.5 text-[#002187] dark:text-[#C4D600]" />Funil de envio</h3>
            {segmentFunnel && info ? (
              <FunnelCard title={info.label} detail={info.trigger} counts={segmentFunnel} failures={segmentFunnel.failures} />
            ) : (
              <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-4">
                {report.funnel.bySegment.map((item) => <FunnelCard key={item.segment} title={segmentInfo(item.segment)!.label} detail={segmentInfo(item.segment)!.trigger} counts={item} failures={item.failures} />)}
                <FunnelCard title="Total" detail="todas as pesquisas" counts={report.funnel.total} failures={report.funnel.failures} />
              </div>
            )}
            {(segmentFunnel ?? report.funnel.total).failed > 0 && (
              <section aria-label="Motivos das falhas" className="rounded-xl border border-red-100 bg-red-50/50 p-3 dark:border-red-500/20 dark:bg-red-500/[0.06]">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h4 className="flex items-center gap-1.5 text-xs font-bold text-red-700 dark:text-red-300"><AlertTriangle className="h-3.5 w-3.5 shrink-0" />Motivos das falhas ({(segmentFunnel ?? report.funnel.total).failed})</h4>
                  <button type="button" onClick={() => setFailureGroup({ key: "", title: "" })} className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 text-[11px] font-semibold text-red-700 hover:bg-red-50 dark:border-red-500/30 dark:bg-transparent dark:text-red-300 dark:hover:bg-red-500/10"><PhoneOff className="h-3.5 w-3.5" />Ver todos os números</button>
                </div>
                <ul className="space-y-1.5">
                  {(segmentFunnel?.failures ?? report.funnel.failures).map((item) => (
                    <li key={item.key}>
                      <button type="button" onClick={() => setFailureGroup({ key: item.key, title: item.reason, hint: item.hint })} className="flex w-full min-w-0 cursor-pointer items-start justify-between gap-3 rounded-lg bg-white px-3 py-2 text-left transition-colors hover:bg-red-50 dark:bg-white/[0.04] dark:hover:bg-red-500/10">
                        <span className="min-w-0">
                          <span className="block break-words text-xs font-semibold text-slate-900 dark:text-white">{item.reason}</span>
                          <span className="block break-words text-[10px] text-slate-500 dark:text-slate-400">{item.hint}{item.bothVariants > 0 ? ` · ${item.bothVariants} testado(s) com e sem o 9º dígito` : ""}{item.code ? ` · erro ${item.code}` : ""}</span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-0.5">
                          <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-red-700 dark:bg-red-500/20 dark:text-red-300">{item.count}</span>
                          <span className="text-[10px] font-semibold text-[#002187] dark:text-[#C4D600]">Ver números</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          <div className="grid gap-4 xl:grid-cols-[300px_minmax(0,1fr)]">
            <article className={card}>
              <h3 className="mb-3 text-xs font-bold text-slate-900 dark:text-white">Distribuição das notas</h3>
              <ul className="space-y-1.5">
                {report.distribution.map((item) => (
                  <li key={item.score} className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <span className="w-5 text-right font-semibold tabular-nums">{item.score}</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><span className={`block h-full rounded-full ${BAR[npsBand(item.score)]}`} style={{ width: `${(item.count / highest) * 100}%` }} /></span>
                    <span className="w-6 text-right tabular-nums">{item.count}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2 text-[10px]">
                {(Object.keys(NPS_BANDS) as NpsBand[]).map((band) => <span key={band} className={`rounded-full px-2 py-0.5 font-semibold ${NPS_BAND_BADGE[band]}`}>{NPS_BANDS[band].range} {NPS_BANDS[band].label.toLowerCase()}</span>)}
              </div>
            </article>
            <AnswersList key={tab} items={report.latest} showSegment={tab === "geral"} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {segment !== "atendimento" && <Ranking icon={Store} title="NPS por loja" rows={report.stores} empty="Sem pesquisas com loja no período." />}
            <Ranking icon={UserRound} title={segment === "atendimento" ? "NPS por atendente" : segment ? "NPS por vendedor" : "NPS por atendente / vendedor"} rows={report.people} empty="Sem avaliações com atendente no período." />
          </div>

          {tab === "geral" && (
            <article className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-[#07194f]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4 dark:border-slate-800">
                <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white"><Users className="h-3.5 w-3.5 text-[#002187] dark:text-[#C4D600]" />Notas por cliente</h3>
                <span className="text-[10px] text-slate-400">Clientes que responderam no período · última nota de cada pesquisa</span>
              </div>
              {report.customers.length === 0 ? (
                <p className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">Nenhum cliente respondeu no período.</p>
              ) : (
                <div className="max-h-96 overflow-auto">
                  <table className="table-sticky-first w-full min-w-[640px] text-left text-xs">
                    <thead className="sticky top-0 bg-white text-slate-500 dark:bg-[#07194f] dark:text-slate-400">
                      <tr>{["Cliente", "Nota 1 (atendimento / 30 min)", "Nota 2 (30 dias)", "Média do cliente", "Última resposta"].map((title) => <th key={title} scope="col" className="px-4 py-2 font-semibold">{title}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {report.customers.map((item) => (
                        <tr key={item.contactId} className="text-slate-700 dark:text-slate-200">
                          <td className="px-4 py-2 font-medium">{item.name}</td>
                          <td className="px-4 py-2"><NoteCell value={item.note1} pending={item.note1Pending} /></td>
                          <td className="px-4 py-2"><NoteCell value={item.note2} pending={item.note2Pending} /></td>
                          <td className="px-4 py-2"><NpsScoreBadge score={item.composite} /></td>
                          <td className="whitespace-nowrap px-4 py-2 tabular-nums">{new Date(item.lastAnsweredAt).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </article>
          )}
        </div>
      )}
      <p className="flex items-center gap-1.5 text-[10px] text-slate-400"><Send className="h-3 w-3" />Avaliações antigas de 1 a 5 não entram nestes números.</p>
      {failureGroup && (
        <NpsFailuresDialog period={period} segment={segment} group={failureGroup.key ? failureGroup : null} onClose={() => setFailureGroup(null)} />
      )}
    </section>
  );
}
