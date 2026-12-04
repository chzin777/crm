"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Pagination } from "@/components/dashboard/DashboardKit";
import { DEFAULT_PAGE_SIZE, PAGE_SIZES } from "@/lib/billing/rules";
import { AlertTriangle, CheckCircle2, ChevronDown, Phone, PhoneOff, RefreshCw, Search, TrendingUp, Users, Wallet } from "lucide-react";
import { formatBrazilianPhone } from "@/components/contacts/ContactDetailModal";
import { useToast } from "@/components/ToastProvider";
import { usePhoneDisplay } from "@/hooks/usePhoneDisplay";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import {
  BillingFiltersForm, FilterToggle, PageHeader, filtersFromQuery, StageBadge, StatusBadge, brDate, cardClass, defaultFilters, filtersBody, ghostButton, money, primaryButton, readJson, titleName,
  type FilterState,
} from "@/components/financeiro/shared";

type Title = { id: string; ref: string; due: string | null; amount: number; daysLate: number; call1: string | null; call2: string | null };
type Customer = {
  cpf: string; name: string; store: string; storeCode: string; amount: number; oldestDue: string | null; daysLate: number; stage: "none" | "call1" | "call2";
  phone: string | null; phoneValid: boolean; phoneReason: string | null; titles: Title[];
};
type Result = {
  customers: Customer[]; stores: { code: string; name: string }[]; totals: { customers: number; titles: number; amount: number; invalidPhones: number };
  page: number; pageSize: number; totalCount: number; totalPages: number;
};

export default function InadimplentesPage() {
  const toast = useToast();
  const phoneDisplay = usePhoneDisplay();
  const [filters, setFilters] = useState<FilterState>(defaultFilters);
  // Filtros aplicados (a paginação navega sobre eles; o formulário pode estar sendo editado).
  const [applied, setApplied] = useState<FilterState>(defaultFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [showFilters, setShowFilters] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const listTop = useRef<HTMLDivElement>(null);

  const load = useCallback(async (next: FilterState, nextPage: number, nextSize: number, fresh = false) => {
    setLoading(true);
    setError("");
    try {
      const data = await readJson<Result>(await fetch("/api/financeiro/clientes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filters: filtersBody(next), page: nextPage, pageSize: nextSize, fresh }) }));
      setResult(data);
      setPage(data.page);
      setExpanded(null);
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "Não foi possível carregar.";
      setError(message);
      toast.error("Inadimplentes", message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  // Atalho da Régua (ex.: ?stage=call1&minDaysLate=60): já abre filtrado.
  useEffect(() => {
    const initial = filtersFromQuery(window.location.search);
    const fromShortcut = window.location.search.length > 1;
    if (fromShortcut) { setFilters(initial); setApplied(initial); setShowFilters(true); }
    void load(initial, 1, DEFAULT_PAGE_SIZE);
  }, [load]);

  const customers = result?.customers ?? [];
  const totals = result?.totals;
  // Filtro novo ou tamanho de página novo: volta para a página 1. Troca de página: rola até o topo da lista.
  const applyFilters = (next: FilterState) => { setApplied(next); setPage(1); void load(next, 1, pageSize); };
  const goToPage = (next: number) => {
    setPage(next);
    void load(applied, next, pageSize);
    listTop.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const changePageSize = (size: number) => {
    setPageSize(size);
    setPage(1);
    void load(applied, 1, size);
    listTop.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const rangeFrom = result && result.totalCount ? (result.page - 1) * result.pageSize + 1 : 0;
  const rangeTo = result ? Math.min(result.totalCount, result.page * result.pageSize) : 0;

  return (
    <main className="min-w-0 space-y-5 px-0 pb-6 pt-1 sm:p-8 laptop:space-y-4 laptop:px-0 laptop:pt-1">
      <PageHeader title="Inadimplentes" description="Títulos em aberto do VMSet por cliente: atrasados e a vencer, etapa da régua e telefone apto ao WhatsApp.">
        <FilterToggle open={showFilters} onClick={() => setShowFilters((open) => !open)} />
        <button type="button" className={ghostButton} disabled={loading} onClick={() => void load(applied, page, pageSize, true)}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />Atualizar
        </button>
      </PageHeader>

      {showFilters && (
        <section className={`${cardClass} space-y-3`}>
          <BillingFiltersForm value={filters} onChange={setFilters} stores={result?.stores ?? []} />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={ghostButton} onClick={() => { const next = defaultFilters(); setFilters(next); applyFilters(next); }}>Limpar</button>
            <button type="button" className={primaryButton} disabled={loading} onClick={() => applyFilters(filters)}><Search className="h-3.5 w-3.5" />Aplicar</button>
          </div>
        </section>
      )}

      <section aria-label="Resumo da inadimplência" className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          icon={Wallet}
          label="Total em aberto"
          value={totals ? money(totals.amount) : "—"}
          hint={totals ? `${int(totals.titles)} título${totals.titles === 1 ? "" : "s"} no filtro atual` : "Carregando..."}
          featured
        />
        <Kpi icon={Users} label="Clientes" value={totals ? int(totals.customers) : "—"} hint={totals ? `${int(totals.titles)} título${totals.titles === 1 ? "" : "s"} em aberto` : " "} />
        <Kpi icon={TrendingUp} label="Média por cliente" value={totals && totals.customers ? money(totals.amount / totals.customers) : "—"} hint="Valor em aberto ÷ clientes" />
        <Kpi
          icon={PhoneOff}
          label="Telefone inválido"
          value={totals ? int(totals.invalidPhones) : "—"}
          hint={totals && totals.customers ? `${pct(totals.invalidPhones, totals.customers)} dos clientes · fora do WhatsApp` : " "}
          warn={Boolean(totals?.invalidPhones)}
        />
      </section>

      {loading && !result ? (
        <div className={`${cardClass} flex justify-center py-16`}><LoadingSpinner label="Consultando títulos no VMSet..." /></div>
      ) : error && !result ? (
        <div role="alert" className={`${cardClass} flex items-center gap-2 text-sm text-red-600 dark:text-red-400`}><AlertTriangle className="h-4 w-4 shrink-0" /><span className="min-w-0 break-words">{error}</span></div>
      ) : !customers.length ? (
        <div className={`${cardClass} flex flex-col items-center gap-2 py-12 text-center`}>
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#C4D600]/20 text-[#051647] dark:text-[#C4D600]"><CheckCircle2 className="h-5 w-5" /></span>
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Nenhum título em aberto com esses filtros</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Ajuste período, loja, etapa ou dias de atraso nos filtros.</p>
        </div>
      ) : (
        <section ref={listTop} className={`${cardClass} relative scroll-mt-4 overflow-hidden p-0`} aria-busy={loading} aria-label="Clientes inadimplentes">
          <header className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-slate-100 px-4 py-3 dark:border-white/5">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Clientes com títulos em aberto</h2>
            <p className="text-xs tabular-nums text-slate-500 dark:text-slate-400">{int(rangeFrom)}–{int(rangeTo)} de {int(result?.totalCount ?? 0)}</p>
          </header>

          {/* Cabeçalho das colunas: só no desktop (no celular cada cliente vira um card). */}
          <div className={`hidden border-b border-slate-100 bg-slate-50/70 px-4 py-2 text-[10px] font-bold uppercase tracking-wide text-slate-400 lg:grid dark:border-white/5 dark:bg-white/[0.02] ${ROW_GRID}`}>
            <span>Cliente</span>
            <span>Telefone</span>
            <span className="text-right">Em aberto</span>
            <span>Atraso</span>
            <span>Cobrança</span>
            <span className="sr-only">Títulos</span>
          </div>

          <ul className="divide-y divide-slate-100 dark:divide-white/5">
            {customers.map((customer) => {
              const open = expanded === customer.cpf;
              const late = lateTone(customer.daysLate);
              return (
                <li key={customer.cpf} className={open ? "bg-slate-50/60 dark:bg-white/[0.02]" : ""}>
                  <button
                    type="button"
                    onClick={() => setExpanded(open ? null : customer.cpf)}
                    aria-expanded={open}
                    className={`grid w-full min-w-0 cursor-pointer grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 px-4 py-3 text-left transition-colors hover:bg-slate-50 lg:items-center dark:hover:bg-white/[0.03] ${ROW_GRID}`}
                  >
                    {/* Cliente */}
                    <span className="min-w-0">
                      <span className="block break-words text-sm font-semibold text-slate-900 lg:truncate dark:text-white" title={titleName(customer.name)}>{titleName(customer.name)}</span>
                      <span className="mt-0.5 block truncate text-[11px] text-slate-500 dark:text-slate-400">{[maskCpf(customer.cpf), customer.store || "Loja não informada"].filter(Boolean).join(" · ")}</span>
                    </span>
                    {/* Valor (mobile: à direita do nome) */}
                    <span className="text-right lg:hidden">
                      <span className="block whitespace-nowrap text-sm font-bold tabular-nums text-slate-900 dark:text-white">{money(customer.amount)}</span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">{customer.titles.length} título{customer.titles.length === 1 ? "" : "s"}</span>
                    </span>
                    {/* Telefone */}
                    <span className={`col-span-2 inline-flex min-w-0 items-center gap-1.5 text-xs lg:col-span-1 ${customer.phoneValid ? "text-slate-600 dark:text-slate-300" : "text-[#b4521f] dark:text-[#F7915E]"}`}>
                      {customer.phoneValid ? <Phone className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" /> : <PhoneOff className="h-3.5 w-3.5 shrink-0" />}
                      <span className="min-w-0 truncate tabular-nums" title={customer.phoneValid ? undefined : customer.phoneReason ?? undefined}>{customer.phone ? phoneDisplay.show(customer.phone, formatBrazilianPhone) : "Sem telefone"}{customer.phoneValid ? "" : ` · ${customer.phoneReason ?? "inválido"}`}</span>
                    </span>
                    {/* Valor (desktop) */}
                    <span className="hidden text-right lg:block">
                      <span className="block whitespace-nowrap text-sm font-bold tabular-nums text-slate-900 dark:text-white">{money(customer.amount)}</span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">{customer.titles.length} título{customer.titles.length === 1 ? "" : "s"}</span>
                    </span>
                    {/* Atraso, etapa e abrir títulos (mobile: mesma linha) */}
                    <span className="col-span-2 flex min-w-0 flex-wrap items-center gap-2 lg:contents">
                      <span className={`inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${late.className}`}>
                        {customer.daysLate > 0 ? `${int(customer.daysLate)} dia${customer.daysLate === 1 ? "" : "s"} de atraso` : `Vence ${brDate(customer.oldestDue)}`}
                      </span>
                      <span className="lg:block"><StageBadge stage={customer.stage} /></span>
                      <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-semibold text-[#002187] lg:ml-0 lg:justify-self-end dark:text-[#C4D600]">
                        <span className="lg:sr-only">{open ? "Ocultar títulos" : "Ver títulos"}</span>
                        <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
                      </span>
                    </span>
                  </button>
                  {open && (
                    <div className="min-w-0 px-4 pb-4">
                      <ul className="min-w-0 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-white/5 dark:border-white/10 dark:bg-transparent">
                        {customer.titles.map((title) => (
                          <li key={title.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-3 py-2.5 text-xs sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto_minmax(0,1.4fr)]">
                            <span className="min-w-0 truncate font-mono text-slate-700 dark:text-slate-200" title={title.ref}>{title.ref}</span>
                            <span className="whitespace-nowrap text-right font-semibold tabular-nums text-slate-900 sm:order-3 dark:text-white">{money(title.amount)}</span>
                            <span className={`whitespace-nowrap sm:order-2 ${title.daysLate > 0 ? lateTone(title.daysLate).text : "text-slate-500 dark:text-slate-400"}`}>Venc. {brDate(title.due)}{title.daysLate > 0 ? ` · ${int(title.daysLate)}d` : ""}</span>
                            <span className="flex min-w-0 flex-wrap justify-end gap-1 sm:order-4 sm:justify-start">
                              {title.call1 ? <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">1ª <StatusBadge status={title.call1} /></span> : null}
                              {title.call2 ? <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">2ª <StatusBadge status={title.call2} /></span> : null}
                              {!title.call1 && !title.call2 && <span className="text-[11px] text-slate-400">Sem chamada</span>}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {result && (
            <Pagination
              page={result.page - 1}
              pageSize={result.pageSize}
              total={result.totalCount}
              noun="clientes"
              onChange={(zeroBased) => goToPage(zeroBased + 1)}
              pageSizes={[...PAGE_SIZES]}
              onPageSizeChange={changePageSize}
              className="min-w-0 border-t border-slate-100 px-4 py-3 dark:border-white/5"
            />
          )}
          {/* Troca de página, filtro ou atualização: spinner do sistema sobre a lista. */}
          {loading && (
            <div className="absolute inset-0 z-10 grid place-items-center bg-white/70 backdrop-blur-[1px] dark:bg-[#07194f]/70"><LoadingSpinner label="Atualizando..." /></div>
          )}
        </section>
      )}
    </main>
  );
}

/** Colunas do desktop: cliente, telefone, valor, atraso, etapa e abrir títulos. */
const ROW_GRID = "lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1.4fr)_minmax(7.5rem,1fr)_minmax(9rem,1fr)_8rem_1.5rem]";
const int = (value: number) => value.toLocaleString("pt-BR");
const pct = (part: number, whole: number) => `${((part / whole) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
/** CPF parcial (LGPD): ***.456.789-**. */
const maskCpf = (cpf: string) => {
  const digits = cpf.replace(/\D/g, "");
  return digits.length === 11 ? `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**` : "";
};
/** Gravidade do atraso: a vencer, até 30, até 90 e acima de 90 dias. */
const lateTone = (days: number) =>
  days > 90 ? { className: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300", text: "text-red-600 dark:text-red-400" }
    : days > 30 ? { className: "bg-[#F7915E]/15 text-[#9a3d12] dark:text-[#F7915E]", text: "text-[#9a3d12] dark:text-[#F7915E]" }
      : days > 0 ? { className: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300", text: "text-amber-700 dark:text-amber-300" }
        : { className: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300", text: "text-slate-500" };

function Kpi({ icon: Icon, label, value, hint, featured, warn }: { icon: typeof Users; label: string; value: string; hint: string; featured?: boolean; warn?: boolean }) {
  return (
    <article className={`min-w-0 rounded-2xl border p-4 ${featured ? "border-[#051647] bg-[#051647] text-white dark:border-[#C4D600]/40 dark:bg-[#051647]" : "border-slate-200 bg-white dark:border-slate-800 dark:bg-[#07194f]"}`}>
      <p className={`flex items-center justify-between gap-2 text-xs font-semibold ${featured ? "text-white/75" : "text-slate-500 dark:text-slate-400"}`}>
        <span className="min-w-0 truncate">{label}</span>
        <Icon className={`h-4 w-4 shrink-0 ${featured ? "text-[#C4D600]" : warn ? "text-[#F7915E]" : "text-slate-400"}`} />
      </p>
      <p className={`mt-2 whitespace-nowrap text-xl font-bold sm:text-2xl xl:text-xl 2xl:text-2xl tabular-nums tracking-tight ${featured ? "text-white" : warn ? "text-[#9a3d12] dark:text-[#F7915E]" : "text-slate-900 dark:text-white"}`}>{value}</p>
      <p className={`mt-1 truncate text-[11px] ${featured ? "text-white/70" : "text-slate-500 dark:text-slate-400"}`}>{hint}</p>
    </article>
  );
}
