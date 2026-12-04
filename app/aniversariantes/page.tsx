"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CalendarSearch, Cake, CalendarDays, CalendarRange, CheckCheck, Gift, History, MessageCircle, RefreshCw, Search, Send, Users, X } from "lucide-react";
import { FormSelect } from "@/components/FormSelect";
import { Pagination } from "@/components/dashboard/DashboardKit";
import type { BulkRecipient } from "@/components/BulkSendMessageDialog";
import { BirthdaySendWizard } from "@/components/birthdays/BirthdaySendWizard";
import { BirthdayDispatchHistory } from "@/components/birthdays/BirthdayDispatchHistory";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { formatBrazilianPhone } from "@/components/contacts/ContactDetailModal";
import { useToast } from "@/components/ToastProvider";
import { usePhoneDisplay } from "@/hooks/usePhoneDisplay";
import { BIRTHDAY_PERIOD_MAX_DAYS, BIRTHDAY_RANGE_LABEL, BIRTHDAY_STATUS_LABEL, birthdayDispatchName, birthdayPeriodLabel, parseBirthdayPeriod, type BirthdayKpi, type BirthdayRange, type BirthdayStatus, type BirthdayStatusFilter } from "@/lib/birthdays";

type Row = { id: string; nome: string; telefone: string; aniversario: string; idade: number | null; loja: string; status: BirthdayStatus; enviadoEm: string | null };
type Payload = {
  today: string;
  kpis: Record<BirthdayRange, BirthdayKpi>;
  data: Row[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number; aptos: number };
  stores: string[];
};

const PAGE_SIZES = [20, 50, 100];
const ALL_STORES = "Todas as lojas";
const KPI: { range: BirthdayRange; title: string; icon: typeof Cake }[] = [
  { range: "dia", title: "Aniversariantes do dia", icon: Cake },
  { range: "semana", title: "Aniversariantes da semana", icon: CalendarDays },
  { range: "mes", title: "Aniversariantes do mês", icon: CalendarRange },
];
const STATUS_FILTERS: { value: BirthdayStatusFilter; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "apto", label: "Aptos" },
  { value: "enviado", label: "Já parabenizados" },
  { value: "indisponivel", label: "Indisponíveis" },
];
const STATUS_STYLE: Record<BirthdayStatus, string> = {
  apto: "bg-[#C4D600]/20 text-[#4d5500] dark:text-[#C4D600]",
  enviado: "bg-[#002187]/10 text-[#002187] dark:bg-[#002187]/30 dark:text-sky-200",
  bloqueado: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300",
  descadastrado: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300",
  sem_whatsapp: "bg-[#F7915E]/15 text-[#9a3d12] dark:text-[#F7915E]",
  sem_telefone: "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-400",
};

const todayParts = (text: string) => {
  const [day, month, year] = text.split("/").map(Number);
  return { day, month, year };
};
/** Hoje em Brasília, "AAAA-MM-DD" (valor do input de data). */
const brIsoToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
type Tab = "aniversariantes" | "disparos";
type PeriodMode = "data" | "periodo";
const dateInput = "h-10 w-full min-w-0 cursor-pointer rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[#002187] dark:border-white/10 dark:bg-white/[0.04] dark:text-white dark:[color-scheme:dark] dark:focus:border-[#C4D600]";

/** /aniversariantes: abas Aniversariantes (KPIs, filtros de data/período, lista e envio em stepper) e Disparos (histórico). */
export default function BirthdaysPage() {
  const toast = useToast();
  const phoneDisplay = usePhoneDisplay();
  const [tab, setTab] = useState<Tab>("aniversariantes");
  const [historyKey, setHistoryKey] = useState(0);
  const [periodMode, setPeriodMode] = useState<PeriodMode>("data");
  const [from, setFrom] = useState(brIsoToday);
  const [to, setTo] = useState(brIsoToday);
  const [range, setRange] = useState<BirthdayRange>("dia");
  const [status, setStatus] = useState<BirthdayStatusFilter>("todos");
  const [store, setStore] = useState(ALL_STORES);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Seleção: id → destinatário (persiste entre páginas do mesmo recorte).
  const [selected, setSelected] = useState<Map<string, BulkRecipient>>(new Map());
  const [selectingAll, setSelectingAll] = useState(false);
  const [sending, setSending] = useState<BulkRecipient[] | null>(null);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  // Data específica: início = fim. Período inválido não consulta o servidor.
  const periodTo = periodMode === "data" ? from : to;
  const period = parseBirthdayPeriod(from, periodTo);
  const periodError = range === "periodo" && !period ? (from && periodTo && periodTo < from ? "A data final precisa ser igual ou depois da inicial." : `Escolha datas válidas (até ${BIRTHDAY_PERIOD_MAX_DAYS} dias).`) : "";

  const query = useCallback((extra: Record<string, string> = {}) => {
    const params = new URLSearchParams({ range, status, page: String(page), pageSize: String(pageSize), ...extra });
    if (debounced) params.set("search", debounced);
    if (store !== ALL_STORES) params.set("store", store);
    if (range === "periodo") { params.set("from", from); params.set("to", periodTo); }
    return `/api/aniversariantes?${params}`;
  }, [range, status, page, pageSize, debounced, store, from, periodTo]);

  const load = useCallback(async () => {
    if (periodError) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(query(), { cache: "no-store", signal: controller.signal });
      const body = (await response.json().catch(() => ({}))) as Payload & { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Não foi possível carregar os aniversariantes.");
      setData(body);
      if (body.pagination.page !== page) setPage(body.pagination.page);
    } catch (cause) {
      if ((cause as { name?: string })?.name === "AbortError") return;
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar os aniversariantes.");
    } finally {
      if (request.current === controller) setLoading(false);
    }
  }, [query, page, periodError]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  /** Novo recorte/filtro: volta à 1ª página e limpa a seleção (evita enviar para quem saiu do recorte). */
  const resetWith = (apply: () => void) => {
    apply();
    setPage(1);
    setSelected(new Map());
  };

  const toggle = (row: Row) => setSelected((current) => {
    const next = new Map(current);
    if (next.has(row.id)) next.delete(row.id);
    else next.set(row.id, { contactId: row.id, nome: row.nome, telefone: row.telefone });
    return next;
  });

  const pageAptos = (data?.data ?? []).filter((row) => row.status === "apto");
  const pageAllSelected = pageAptos.length > 0 && pageAptos.every((row) => selected.has(row.id));
  const togglePage = () => setSelected((current) => {
    const next = new Map(current);
    for (const row of pageAptos) {
      if (pageAllSelected) next.delete(row.id);
      else next.set(row.id, { contactId: row.id, nome: row.nome, telefone: row.telefone });
    }
    return next;
  });

  const selectAllFiltered = async () => {
    setSelectingAll(true);
    try {
      const response = await fetch(query({ ids: "1" }), { cache: "no-store" });
      const body = (await response.json().catch(() => ({}))) as { data?: { id: string; nome: string; telefone: string }[]; total?: number; limit?: number; error?: string };
      if (!response.ok || !body.data) throw new Error(body.error ?? "Não foi possível selecionar.");
      setSelected(new Map(body.data.map((row) => [row.id, { contactId: row.id, nome: row.nome, telefone: row.telefone }])));
      if ((body.total ?? 0) > body.data.length) toast.success("Seleção limitada", `Selecionados os ${body.data.length.toLocaleString("pt-BR")} primeiros de ${body.total?.toLocaleString("pt-BR")} aptos (limite por envio).`);
    } catch (cause) {
      toast.error("Não foi possível selecionar", cause instanceof Error ? cause.message : undefined);
    } finally {
      setSelectingAll(false);
    }
  };

  const kpis = data?.kpis;
  const info = data?.pagination;
  const rows = data?.data ?? [];
  const dispatchName = data ? birthdayDispatchName(range, todayParts(data.today), period) : "Aniversariantes";
  const rangeTitle = range === "periodo" && period ? `de ${birthdayPeriodLabel(period)}` : BIRTHDAY_RANGE_LABEL[range];
  const choosePeriod = (mode: PeriodMode) => resetWith(() => { setPeriodMode(mode); setRange("periodo"); });
  const checkbox = "h-4 w-4 shrink-0 cursor-pointer rounded accent-[#002187] disabled:cursor-not-allowed disabled:opacity-30 dark:accent-[#C4D600]";

  return (
    <main className="w-full min-w-0 space-y-4 px-3 pb-28 pt-4 md:px-6 md:pt-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F7915E]">Clientes</p>
          <h1 className="text-2xl font-bold tracking-tight text-[#051647] dark:text-white">Aniversariantes</h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Parabenize pelo WhatsApp com um modelo aprovado. Bloqueados, quem pediu para sair e quem já recebeu nos últimos 30 dias ficam de fora.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/contatos" className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5"><Users className="h-4 w-4" />Contatos</Link>
          {tab === "aniversariantes" && <button type="button" onClick={() => void load()} disabled={loading} aria-label="Atualizar" className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5"><RefreshCw className="h-4 w-4" />Atualizar</button>}
        </div>
      </header>

      <div role="tablist" aria-label="Seções de aniversariantes" className="no-scrollbar inline-flex max-w-full overflow-x-auto rounded-xl bg-slate-100 p-1 dark:bg-white/[0.06] [&>button]:shrink-0">
        {([
          { id: "aniversariantes" as const, label: "Aniversariantes", icon: Cake },
          { id: "disparos" as const, label: "Disparos", icon: History },
        ]).map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls={`panel-${id}`} onClick={() => { if (tab !== id) { setTab(id); if (id === "disparos") setHistoryKey((key) => key + 1); } }} className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold transition-colors ${tab === id ? "bg-white text-[#051647] shadow-xs dark:bg-[#051647] dark:text-white" : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"}`}>
            <Icon className="h-4 w-4" />{label}
          </button>
        ))}
      </div>

      {tab === "disparos" ? (
        <div role="tabpanel" id="panel-disparos" aria-labelledby="tab-disparos"><BirthdayDispatchHistory refreshKey={historyKey} /></div>
      ) : (
      <div role="tabpanel" id="panel-aniversariantes" aria-labelledby="tab-aniversariantes" className="space-y-4">
      <section aria-label="Resumo de aniversariantes" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {KPI.map(({ range: item, title, icon: Icon }) => {
          const value = kpis?.[item];
          const active = range === item;
          return (
            <button
              key={item}
              type="button"
              aria-pressed={active}
              onClick={() => resetWith(() => setRange(item))}
              className={`min-w-0 cursor-pointer rounded-2xl border p-4 text-left transition-colors ${active ? "border-[#051647] bg-[#051647] text-white shadow dark:border-[#C4D600] dark:bg-[#C4D600] dark:text-[#051647]" : "border-slate-200 bg-white hover:border-[#002187]/40 dark:border-white/10 dark:bg-white/[0.03] dark:hover:border-[#C4D600]/40"}`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className={`text-xs font-semibold ${active ? "opacity-80" : "text-slate-500 dark:text-slate-400"}`}>{title}</span>
                <Icon className={`h-4 w-4 shrink-0 ${active ? "" : "text-[#F7915E]"}`} />
              </span>
              <span className={`mt-1 block text-3xl font-extrabold tabular-nums ${active ? "" : "text-[#051647] dark:text-white"}`}>{value ? value.total.toLocaleString("pt-BR") : "—"}</span>
              <span className={`mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] ${active ? "opacity-80" : "text-slate-500 dark:text-slate-400"}`}>
                <span className="inline-flex items-center gap-1"><Send className="h-3 w-3" />{value ? value.aptos.toLocaleString("pt-BR") : "—"} aptos</span>
                <span className="inline-flex items-center gap-1"><CheckCheck className="h-3 w-3" />{value ? value.enviados.toLocaleString("pt-BR") : "—"} já parabenizados</span>
              </span>
            </button>
          );
        })}
        {(() => {
          const active = range === "periodo";
          const value = active ? kpis?.periodo : undefined;
          return (
            <button
              type="button"
              aria-pressed={active}
              onClick={() => { if (!active) choosePeriod(periodMode); }}
              className={`min-w-0 cursor-pointer rounded-2xl border p-4 text-left transition-colors ${active ? "border-[#051647] bg-[#051647] text-white shadow dark:border-[#C4D600] dark:bg-[#C4D600] dark:text-[#051647]" : "border-dashed border-slate-300 bg-white hover:border-[#002187]/40 dark:border-white/15 dark:bg-white/[0.03] dark:hover:border-[#C4D600]/40"}`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className={`text-xs font-semibold ${active ? "opacity-80" : "text-slate-500 dark:text-slate-400"}`}>{active && period ? `Aniversariantes ${rangeTitle}` : "Data ou período"}</span>
                <CalendarSearch className={`h-4 w-4 shrink-0 ${active ? "" : "text-[#F7915E]"}`} />
              </span>
              <span className={`mt-1 block text-3xl font-extrabold tabular-nums ${active ? "" : "text-[#051647] dark:text-white"}`}>{value ? value.total.toLocaleString("pt-BR") : active ? "—" : <span className="text-base font-bold">Escolher datas</span>}</span>
              <span className={`mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] ${active ? "opacity-80" : "text-slate-500 dark:text-slate-400"}`}>
                {active ? (
                  <>
                    <span className="inline-flex items-center gap-1"><Send className="h-3 w-3" />{value ? value.aptos.toLocaleString("pt-BR") : "—"} aptos</span>
                    <span className="inline-flex items-center gap-1"><CheckCheck className="h-3 w-3" />{value ? value.enviados.toLocaleString("pt-BR") : "—"} já parabenizados</span>
                  </>
                ) : <span>Um dia específico ou um intervalo</span>}
              </span>
            </button>
          );
        })()}
      </section>

      {range === "periodo" && (
        <section aria-label="Filtro de data ou período" className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-white/[0.03]">
          <div role="radiogroup" aria-label="Tipo de filtro de data" className="flex h-10 items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/[0.06]">
            {([["data", "Data específica"], ["periodo", "Período"]] as const).map(([mode, label]) => (
              <button key={mode} type="button" role="radio" aria-checked={periodMode === mode} onClick={() => choosePeriod(mode)} className={`h-8 cursor-pointer whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors ${periodMode === mode ? "bg-white text-[#051647] shadow-xs dark:bg-[#051647] dark:text-white" : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"}`}>{label}</button>
            ))}
          </div>
          <label className="min-w-0 flex-1 basis-40 space-y-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 sm:flex-none sm:basis-44">
            <span>{periodMode === "data" ? "Data" : "De"}</span>
            <input type="date" value={from} onChange={(event) => resetWith(() => setFrom(event.target.value))} className={dateInput} />
          </label>
          {periodMode === "periodo" && (
            <label className="min-w-0 flex-1 basis-40 space-y-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 sm:flex-none sm:basis-44">
              <span>Até</span>
              <input type="date" value={to} min={from} onChange={(event) => resetWith(() => setTo(event.target.value))} className={dateInput} />
            </label>
          )}
          <p className={`basis-full text-[11px] sm:basis-auto ${periodError ? "font-medium text-[#9a3d12] dark:text-[#F7915E]" : "text-slate-500 dark:text-slate-400"}`}>{periodError || "Considera o dia e o mês do aniversário, em qualquer ano de nascimento."}</p>
        </section>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <label className="relative min-w-0 flex-1 basis-full sm:basis-64">
          <span className="sr-only">Buscar aniversariante</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Nome ou telefone" className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-[#002187] dark:border-white/10 dark:bg-white/[0.04] dark:text-white dark:focus:border-[#C4D600]" />
        </label>
        <div className="w-full sm:w-52"><FormSelect label="Loja" value={store} options={[ALL_STORES, ...(data?.stores ?? [])]} onChange={(value) => resetWith(() => setStore(value))} /></div>
        <div role="radiogroup" aria-label="Situação" className="flex h-10 max-w-full items-center gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1 dark:bg-white/[0.06]">
          {STATUS_FILTERS.map((item) => (
            <button key={item.value} type="button" role="radio" aria-checked={status === item.value} onClick={() => resetWith(() => setStatus(item.value))} className={`h-8 shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition-colors ${status === item.value ? "bg-white text-[#051647] shadow-xs dark:bg-[#051647] dark:text-white" : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"}`}>{item.label}</button>
          ))}
        </div>
      </div>

      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">{error}</p>}

      <section className="relative min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-white/[0.03]" aria-busy={loading}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-white/5">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#051647] dark:text-white">Aniversariantes {rangeTitle}{data ? <span className="font-normal text-slate-400"> · hoje {data.today}</span> : null}</h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{info ? `${info.total.toLocaleString("pt-BR")} no filtro · ${info.aptos.toLocaleString("pt-BR")} aptos para envio` : "Carregando..."}</p>
          </div>
          {info && info.aptos > 0 && (
            <button type="button" onClick={() => void selectAllFiltered()} disabled={selectingAll} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-[#051647] hover:bg-slate-50 disabled:opacity-60 dark:border-white/10 dark:text-white dark:hover:bg-white/5">
              <CheckCheck className="h-3.5 w-3.5" />{selectingAll ? "Selecionando..." : `Selecionar todos os aptos (${info.aptos.toLocaleString("pt-BR")})`}
            </button>
          )}
        </div>

        {loading && !data ? (
          <div className="flex justify-center py-14"><LoadingSpinner label="Carregando aniversariantes..." /></div>
        ) : rows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <Gift className="mx-auto h-6 w-6 text-slate-400" />
            <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">Nenhum aniversariante {rangeTitle} neste filtro</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Mude a data, a busca, a loja ou a situação.</p>
          </div>
        ) : (
          <div>
            {/* Celular: cards; tablet/desktop: tabela. */}
            <ul className="divide-y divide-slate-100 md:hidden dark:divide-white/5" aria-label="Aniversariantes">
              {rows.map((row) => (
                <li key={row.id} className="flex min-w-0 items-start gap-3 px-4 py-3">
                  <input type="checkbox" className={`${checkbox} mt-1`} checked={selected.has(row.id)} disabled={row.status !== "apto"} onChange={() => toggle(row)} aria-label={`Selecionar ${row.nome}`} />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold text-slate-900 dark:text-white">{row.nome}</p>
                    <p className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">{row.telefone ? phoneDisplay.show(row.telefone, formatBrazilianPhone) : "Sem telefone"}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 font-semibold text-[#051647] dark:text-white"><Cake className="h-3 w-3 text-[#F7915E]" />{row.aniversario}{row.idade !== null ? ` · ${row.idade} anos` : ""}</span>
                      {row.loja && <span>· {row.loja}</span>}
                    </p>
                    <span className={`mt-1.5 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS_STYLE[row.status]}`}>{BIRTHDAY_STATUS_LABEL[row.status]}{row.enviadoEm ? ` em ${new Date(row.enviadoEm).toLocaleDateString("pt-BR")}` : ""}</span>
                  </div>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[760px] border-collapse text-left">
                <thead className="bg-slate-50/80 text-[10px] font-bold uppercase text-slate-400 dark:bg-white/[0.03]">
                  <tr>
                    <th className="w-10 px-4 py-3"><input type="checkbox" className={checkbox} checked={pageAllSelected} disabled={pageAptos.length === 0} onChange={togglePage} aria-label="Selecionar os aptos desta página" /></th>
                    <th className="px-2 py-3">Cliente</th>
                    <th className="px-3 py-3">Aniversário</th>
                    <th className="px-3 py-3">Loja</th>
                    <th className="px-4 py-3">Situação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {rows.map((row) => (
                    <tr key={row.id} className={selected.has(row.id) ? "bg-[#C4D600]/[0.07]" : ""}>
                      <td className="px-4 py-2.5"><input type="checkbox" className={checkbox} checked={selected.has(row.id)} disabled={row.status !== "apto"} onChange={() => toggle(row)} aria-label={`Selecionar ${row.nome}`} /></td>
                      <td className="px-2 py-2.5">
                        <p className="max-w-[320px] truncate text-xs font-semibold text-slate-900 dark:text-white" title={row.nome}>{row.nome}</p>
                        <p className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">{row.telefone ? phoneDisplay.show(row.telefone, formatBrazilianPhone) : "Sem telefone"}</p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs font-semibold tabular-nums text-[#051647] dark:text-white">{row.aniversario}{row.idade !== null ? <span className="font-normal text-slate-500 dark:text-slate-400"> · {row.idade} anos</span> : null}</td>
                      <td className="px-3 py-2.5 text-xs text-slate-600 dark:text-slate-300">{row.loja || "—"}</td>
                      <td className="px-4 py-2.5"><span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS_STYLE[row.status]}`}>{BIRTHDAY_STATUS_LABEL[row.status]}{row.enviadoEm ? ` em ${new Date(row.enviadoEm).toLocaleDateString("pt-BR")}` : ""}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {info && info.total > 0 && (
          <Pagination
            className="border-t border-slate-100 px-4 py-3 dark:border-white/5"
            page={info.page - 1}
            pageSize={info.pageSize}
            total={info.total}
            noun="aniversariantes"
            onChange={(next) => setPage(next + 1)}
            pageSizes={PAGE_SIZES}
            onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
            edges
          />
        )}
        {/* Troca de recorte, filtro, página ou atualização: spinner do sistema sobre a lista. */}
        {loading && data && (
          <div className="absolute inset-0 z-10 grid place-items-center bg-white/70 backdrop-blur-[1px] dark:bg-[#030d29]/70"><LoadingSpinner label="Carregando aniversariantes..." /></div>
        )}
      </section>
      </div>
      )}

      {tab === "aniversariantes" && selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-40 mx-auto flex w-fit max-w-[calc(100vw-24px)] items-center gap-2 rounded-2xl bg-[#051647] px-3 py-2.5 text-white shadow-2xl sm:gap-3 sm:px-4">
          <span className="text-sm tabular-nums">{selected.size.toLocaleString("pt-BR")} selecionado{selected.size === 1 ? "" : "s"}</span>
          <button type="button" onClick={() => setSelected(new Map())} aria-label="Limpar seleção" className="cursor-pointer rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
          <button type="button" onClick={() => setSending([...selected.values()])} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#C4D600] px-3 py-1.5 text-xs font-bold text-[#051647] hover:bg-[#d4e33a]"><MessageCircle className="h-3.5 w-3.5" />Enviar parabéns</button>
        </div>
      )}

      {sending && (
        <BirthdaySendWizard
          dispatchName={dispatchName}
          recipients={sending}
          onClose={(sent) => {
            setSending(null);
            if (!sent) return;
            setSelected(new Map());
            setHistoryKey((key) => key + 1);
            void load();
          }}
        />
      )}
    </main>
  );
}
