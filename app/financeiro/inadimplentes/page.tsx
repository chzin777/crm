"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Pagination } from "@/components/dashboard/DashboardKit";
import { DEFAULT_PAGE_SIZE, PAGE_SIZES } from "@/lib/billing/rules";
import { ChevronDown, Phone, PhoneOff, RefreshCw, Search, Users, Wallet, FileText, AlertTriangle } from "lucide-react";
import { useToast } from "@/components/ToastProvider";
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
    <main className="min-w-0 space-y-5 px-0 pb-6 pt-1 sm:p-8">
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

      <div className="grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={Users} label="Clientes" value={String(result?.totals.customers ?? "-")} />
        <Kpi icon={FileText} label="Títulos" value={String(result?.totals.titles ?? "-")} />
        <Kpi icon={Wallet} label="Em aberto" value={result ? money(result.totals.amount) : "-"} />
        <Kpi icon={PhoneOff} label="Telefone inválido" value={String(result?.totals.invalidPhones ?? "-")} tone="warn" />
      </div>

      {loading && !result ? (
        <div className="flex justify-center py-16"><LoadingSpinner label="Consultando títulos no VMSet" /></div>
      ) : error && !result ? (
        <div className={`${cardClass} flex items-center gap-2 text-sm text-red-600`}><AlertTriangle className="h-4 w-4 shrink-0" /><span className="min-w-0 break-words">{error}</span></div>
      ) : !customers.length ? (
        <div className={`${cardClass} py-10 text-center text-sm text-slate-500`}>Nenhum título em aberto com esses filtros.</div>
      ) : (
        <section className={`min-w-0 space-y-2 transition-opacity ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
          <div ref={listTop} className="flex min-w-0 scroll-mt-4 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 text-xs text-slate-500 dark:text-slate-400">
            <span>Mostrando <b className="tabular-nums text-slate-700 dark:text-slate-200">{rangeFrom}–{rangeTo}</b> de <b className="tabular-nums text-slate-700 dark:text-slate-200">{result?.totalCount ?? 0}</b> clientes</span>
            <span className="tabular-nums">Página {result?.page ?? 1} de {result?.totalPages ?? 1}</span>
          </div>
          {customers.map((customer) => {
            const open = expanded === customer.cpf;
            return (
              <article key={customer.cpf} className={`${cardClass} p-0`}>
                <button type="button" onClick={() => setExpanded(open ? null : customer.cpf)} className="flex w-full min-w-0 cursor-pointer flex-col gap-2 p-3 text-left sm:flex-row sm:items-center sm:gap-4 sm:p-4" aria-expanded={open}>
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="min-w-0 break-words text-sm font-semibold text-slate-900 dark:text-white">{titleName(customer.name)}</span>
                      <StageBadge stage={customer.stage} />
                    </div>
                    <p className="mt-0.5 min-w-0 truncate text-[11px] text-slate-500 dark:text-slate-400">{customer.store || "Loja não informada"}</p>
                    <p className={`mt-0.5 inline-flex min-w-0 max-w-full items-center gap-1 text-[11px] ${customer.phoneValid ? "text-emerald-700 dark:text-emerald-300" : "text-[#b4521f] dark:text-[#F7915E]"}`}>
                      {customer.phoneValid ? <Phone className="h-3 w-3 shrink-0" /> : <PhoneOff className="h-3 w-3 shrink-0" />}
                      <span className="truncate">{customer.phone || "Sem telefone"}{customer.phoneValid ? "" : ` · ${customer.phoneReason}`}</span>
                    </p>
                  </div>
                  <div className="flex min-w-0 items-center justify-between gap-4 sm:justify-end">
                    <div className="text-left sm:text-right">
                      <p className="text-sm font-bold text-slate-900 dark:text-white">{money(customer.amount)}</p>
                      <p className={`text-[11px] font-semibold ${customer.daysLate > 0 ? "text-red-600 dark:text-red-400" : "text-slate-500"}`}>
                        {customer.daysLate > 0 ? `${customer.daysLate} dia(s) de atraso` : `Vence ${brDate(customer.oldestDue)}`}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">{customer.titles.length} título(s)<ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} /></span>
                  </div>
                </button>
                {open && (
                  <div className="min-w-0 border-t border-slate-100 p-3 sm:p-4 dark:border-slate-800">
                    <ul className="min-w-0 space-y-2">
                      {customer.titles.map((title) => (
                        <li key={title.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-white/5">
                          <span className="min-w-0 font-mono text-slate-700 dark:text-slate-200">{title.ref}</span>
                          <span className="text-slate-500">Venc. {brDate(title.due)}{title.daysLate > 0 ? ` · ${title.daysLate}d` : ""}</span>
                          <span className="font-semibold text-slate-800 dark:text-white">{money(title.amount)}</span>
                          <span className="flex min-w-0 flex-wrap gap-1">
                            {title.call1 ? <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">1ª <StatusBadge status={title.call1} /></span> : null}
                            {title.call2 ? <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">2ª <StatusBadge status={title.call2} /></span> : null}
                            {!title.call1 && !title.call2 && <span className="text-[11px] text-slate-400">Sem chamada</span>}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </article>
            );
          })}
          {result && (
            <Pagination
              page={result.page - 1}
              pageSize={result.pageSize}
              total={result.totalCount}
              noun={`clientes · página ${result.page} de ${result.totalPages}`}
              onChange={(zeroBased) => goToPage(zeroBased + 1)}
              pageSizes={[...PAGE_SIZES]}
              onPageSizeChange={changePageSize}
              className="mt-3 min-w-0 border-t border-slate-100 pt-3 dark:border-white/5"
            />
          )}
        </section>
      )}
    </main>
  );
}

function Kpi({ icon: Icon, label, value, tone }: { icon: typeof Users; label: string; value: string; tone?: "warn" }) {
  return (
    <div className={`${cardClass} flex min-w-0 items-center gap-3 p-3`}>
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tone === "warn" ? "bg-[#F7915E]/15 text-[#b4521f]" : "bg-[#051647]/5 text-[#002187] dark:bg-white/10 dark:text-[#C4D600]"}`}><Icon className="h-4 w-4" /></span>
      <div className="min-w-0">
        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">{label}</p>
        <p className="truncate text-sm font-bold text-slate-900 sm:text-base dark:text-white">{value}</p>
      </div>
    </div>
  );
}
