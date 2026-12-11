"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeftRight, ArrowRight, ChevronDown, CircleHelp, FileSpreadsheet, PackageSearch, Search, ShoppingCart, SlidersHorizontal, Store, Target, Truck } from "lucide-react";
import type { NeedRow, NoSalesRow, Page, ReplenishSummary, RevenueReport } from "@/lib/inteligencia/types";
import type { Filters } from "@/components/inteligencia/IntelligenceDashboard";
import { FilterSelect } from "@/components/dashboard/DashboardKit";
import { catLabel, Chips, COLORS, dateBR, dec, downloadCsv, EASE, Empty, ErrorBox, Field, GhostButton, inputClass, int, Kpi, Loading, money, Notice, Pager, Panel, Seg, SHELF_CATEGORIES, th, useJson } from "@/components/inteligencia/kit";

type Filtered = { groups: number; need: number; transferQty: number; buyQty: number; buyValue: number; noSalesGroups: number };
type NeedResponse = { summary: ReplenishSummary; filtered: Filtered; page: Page<NeedRow> };
type NoSalesResponse = { summary: ReplenishSummary; page: Page<NoSalesRow> };

const PAGE_SIZE = 15;

/** Pergunta 4: o que comprar ou remanejar para cada loja ficar com 4 meses de estoque. */
export function ReplenishTab({ filters }: { filters: Filters }) {
  const [cats, setCats] = useState<string[]>(["ARMACAO", "OCULOS SOLAR"]);
  const [store, setStore] = useState("");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [minimum, setMinimum] = useState(2);
  const [order, setOrder] = useState<"necessidade" | "compra" | "cobertura">("necessidade");
  const [view, setView] = useState<"abaixo" | "sem-venda">("abaixo");
  const [page, setPage] = useState(1);
  const stores = useJson<RevenueReport>(`/api/inteligencia/faturamento?${filters.query}`);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);
  const baseQuery = `${filters.query}&meta=4&minimo=${minimum}&regiao=${filters.region}&categorias=${encodeURIComponent(cats.join(","))}${store ? `&loja=${store}` : ""}${debounced ? `&busca=${encodeURIComponent(debounced)}` : ""}`;
  // Filtro novo volta para a página 1.
  const [lastQuery, setLastQuery] = useState(baseQuery + view + order);
  if (lastQuery !== baseQuery + view + order) {
    setLastQuery(baseQuery + view + order);
    setPage(1);
  }
  const needs = useJson<NeedResponse>(view === "abaixo" ? `/api/inteligencia/reposicao?${baseQuery}&ordem=${order}&pagina=${page}&tamanho=${PAGE_SIZE}` : null);
  const noSales = useJson<NoSalesResponse>(view === "sem-venda" ? `/api/inteligencia/reposicao?${baseQuery}&tipo=sem-venda&pagina=${page}&tamanho=${PAGE_SIZE}` : null);
  const summary = needs.data?.summary ?? noSales.data?.summary;
  const filtered = needs.data?.filtered;
  const storeOptions = useMemo(
    () =>
      (stores.data?.stores ?? [])
        .filter((s) => filters.region === "Todas" || s.region === filters.region)
        .sort((a, b) => a.code - b.code)
        .map((s) => ({ value: String(s.code), label: `${s.label}${s.sub ? ` ${s.sub}` : ""}` })),
    [stores.data, filters.region],
  );
  const [exporting, setExporting] = useState(false);

  const toggleCat = (c: string) => setCats((prev) => (prev.includes(c) ? (prev.length > 1 ? prev.filter((x) => x !== c) : prev) : [...prev, c]));

  /** Planilha com tudo do filtro atual: busca as páginas uma a uma (100 por vez), nunca tudo de uma vez. */
  const exportAll = async () => {
    setExporting(true);
    try {
      const all: NeedRow[] = [];
      for (let p = 1; p < 200; p++) {
        const res = await fetch(`/api/inteligencia/reposicao?${baseQuery}&ordem=${order}&pagina=${p}&tamanho=100`);
        const body = (await res.json()) as NeedResponse;
        if (!res.ok) throw new Error();
        all.push(...body.page.items);
        if (p * 100 >= body.page.total) break;
      }
      const lines: (string | number)[][] = [];
      for (const r of all) {
        const base = [r.store.label, r.brand, catLabel(r.category), r.stock, Math.round(r.monthly * 10) / 10, Math.round(r.coverMonths * 10) / 10, r.need];
        for (const t of r.transfers) lines.push([...base, "Remanejar", t.fromLabel, t.code, t.description, t.qty, t.sameProduct ? "mesmo produto" : "mesma marca, outro modelo"]);
        for (const b of r.buy) lines.push([...base, "Comprar", "", b.code, b.description, b.qty, `vendeu ${b.soldHere} no período`]);
      }
      downloadCsv(
        `compras-e-remanejamento-${filters.from}-a-${filters.to}.csv`,
        ["Loja", "Marca", "Categoria", "Estoque", "Média/mês", "Cobertura (meses)", "Necessidade (4 meses)", "Ação", "Loja de origem", "Código", "Produto", "Qtd", "Observação"],
        lines,
      );
    } catch {
      alert("Não foi possível gerar a planilha agora.");
    } finally {
      setExporting(false);
    }
  };

  const error = needs.error ?? noSales.error;
  const loading = view === "abaixo" ? needs.loading : noSales.loading;
  return (
    <div className="space-y-5">
      <Panel
        icon={SlidersHorizontal}
        title="O que precisamos comprar ou remanejar?"
        subtitle={
          <>
            Cobertura = estoque atual ÷ média de vendas de {summary ? `${dateBR(summary.from)} a ${dateBR(summary.to)}` : "período"}. Meta: <strong className="font-semibold text-slate-700">4 meses</strong>. O remanejamento sai só de lojas da mesma região que estão acima da meta e deixa
            nelas pelo menos {minimum} {minimum === 1 ? "mês" : "meses"} de cobertura. O que faltar vira compra.
          </>
        }
        bodyClass="space-y-4 px-4 pb-5 sm:px-6"
      >
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Loja">
            <FilterSelect icon={Store} label="Loja" allLabel="Todas as lojas" value={store} options={storeOptions} onChange={setStore} />
          </Field>
          <Field label="Marca">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Ex.: Ray Ban" className={`${inputClass} w-48 cursor-text pl-9`} />
            </div>
          </Field>
          <Field label="Cobertura mínima na origem">
            <Seg value={minimum} onChange={setMinimum} options={[1, 2, 3].map((m) => ({ value: m, label: `${m} ${m === 1 ? "mês" : "meses"}` }))} />
          </Field>
          {view === "abaixo" && (
            <Field label="Ordenar por">
              <Seg
                value={order}
                onChange={setOrder}
                options={[
                  { value: "necessidade", label: "Necessidade" },
                  { value: "compra", label: "Valor de compra" },
                  { value: "cobertura", label: "Menor cobertura" },
                ]}
              />
            </Field>
          )}
        </div>
        <Chips options={SHELF_CATEGORIES} selected={cats} onToggle={toggleCat} />
      </Panel>

      {error && <ErrorBox message={error} />}
      {!summary && !error && <Loading text="Calculando cobertura, remanejamentos e compras…" />}

      {summary && (
        <>
          {!summary.data.complete && <Notice tone="warn">Há dias do período ainda sincronizando: a média de vendas pode estar subestimada.</Notice>}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <Kpi icon={Target} tone="rose" label="Abaixo de 4 meses" value={filtered?.groups ?? summary.groups} format={int} sub={<span>marca × categoria × loja</span>} />
            <Kpi icon={PackageSearch} label="Peças necessárias" value={filtered?.need ?? summary.need} format={int} sub={<span>para chegar a 4 meses</span>} delay={0.04} />
            <Kpi icon={Truck} tone="lime" label="Remanejar" value={filtered?.transferQty ?? summary.transferQty} format={(n) => `${int(n)} pç`} sub={<span>de outras lojas da região</span>} delay={0.08} />
            <Kpi icon={ShoppingCart} tone="orange" label="Comprar" value={filtered?.buyQty ?? summary.buyQty} format={(n) => `${int(n)} pç`} sub={<span>{money(filtered?.buyValue ?? summary.buyValue)} a preço de venda</span>} delay={0.12} />
            <Kpi icon={CircleHelp} tone="slate" label="Sem venda no período" value={filtered?.noSalesGroups ?? summary.noSalesGroups} format={int} sub={<span>cobertura não calculável</span>} delay={0.16} />
          </div>
        </>
      )}

      {summary && (
        <Panel
          icon={view === "abaixo" ? ArrowLeftRight : CircleHelp}
          tone={view === "abaixo" ? "blue" : "slate"}
          title={view === "abaixo" ? "Marcas e categorias abaixo da meta, por loja" : "Sem venda no período: cobertura não pôde ser calculada"}
          subtitle={view === "abaixo" ? "Toque numa linha para ver os códigos a remanejar e a comprar." : "Essas marcas e categorias têm estoque na loja mas nenhuma venda no período usado no cálculo; a cobertura não pode ser calculada pela média de vendas."}
          actions={
            <>
              <Seg
                size="sm"
                value={view}
                onChange={setView}
                options={[
                  { value: "abaixo", label: "Abaixo da meta" },
                  { value: "sem-venda", label: "Sem venda" },
                ]}
              />
              {view === "abaixo" && (
                <GhostButton icon={FileSpreadsheet} onClick={exportAll} disabled={exporting}>
                  {exporting ? "Gerando…" : "Planilha"}
                </GhostButton>
              )}
            </>
          }
          delay={0.1}
        >
          <div className={`transition-opacity duration-300 ${loading ? "opacity-60" : ""}`}>
            {view === "abaixo" && needs.data && (
              <>
                {needs.data.page.items.length === 0 && <Empty icon={Target} title="Nada abaixo de 4 meses" text="Nenhuma marca ou categoria abaixo da meta com esses filtros." />}
                {needs.data.page.items.length > 0 && (
                  <div className="hidden grid-cols-[minmax(220px,1.4fr)_minmax(200px,1.2fr)_repeat(3,minmax(90px,0.6fr))_20px] gap-x-4 border-y border-slate-100 bg-slate-50/60 px-6 lg:grid">
                    <span className={`${th} px-0`}>Marca e loja</span>
                    <span className={`${th} px-0`}>Cobertura</span>
                    <span className={`${th} px-0 text-right`}>Precisa</span>
                    <span className={`${th} px-0 text-right`}>Remanejar</span>
                    <span className={`${th} px-0 text-right`}>Comprar</span>
                    <span />
                  </div>
                )}
                <ul className="divide-y divide-slate-100">
                  {needs.data.page.items.map((r, i) => (
                    <NeedItem key={r.id} r={r} index={i} />
                  ))}
                </ul>
                <Pager page={needs.data.page.page} size={needs.data.page.size} total={needs.data.page.total} onPage={setPage} />
              </>
            )}
            {view === "sem-venda" && noSales.data && (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-[13px]">
                    <thead>
                      <tr className="border-y border-slate-100 bg-slate-50/60 text-left">
                        <th className={`${th} pl-6`}>Loja</th>
                        <th className={th}>Marca</th>
                        <th className={`${th} text-right`}>Estoque</th>
                        <th className={`${th} text-right`}>Valor</th>
                        <th className={`${th} pr-6 text-right`}>Cobertura</th>
                      </tr>
                    </thead>
                    <tbody className="tabular-nums">
                      {noSales.data.page.items.map((r) => (
                        <tr key={`${r.store.code}|${r.brand}|${r.category}`} className="border-b border-slate-100 last:border-0">
                          <td className="py-2.5 pl-6 pr-3 font-semibold text-slate-900">{r.store.label}</td>
                          <td className="px-3 py-2.5">
                            {r.brand} <span className="text-slate-400">· {catLabel(r.category)}</span>
                          </td>
                          <td className="px-3 py-2.5 text-right">{int(r.stock)}</td>
                          <td className="px-3 py-2.5 text-right">{money(r.value)}</td>
                          <td className="py-2.5 pl-3 pr-6 text-right text-xs text-slate-400">não calculável (sem venda)</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pager page={noSales.data.page.page} size={noSales.data.page.size} total={noSales.data.page.total} onPage={setPage} />
              </>
            )}
          </div>
        </Panel>
      )}
    </div>
  );
}

/** Peças por loja de origem (resumo da remessa). */
function byOrigin(r: NeedRow): [string, number][] {
  const map = new Map<string, number>();
  for (const t of r.transfers) map.set(t.fromLabel, (map.get(t.fromLabel) ?? 0) + t.qty);
  return [...map].sort((a, b) => b[1] - a[1]);
}

function NeedItem({ r, index }: { r: NeedRow; index: number }) {
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const coverPct = Math.min(100, (r.coverMonths / 4) * 100);
  const coverColor = r.coverMonths < 1 ? COLORS.critical : r.coverMonths < 2 ? COLORS.serious : COLORS.warning;
  return (
    <motion.li initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: Math.min(index * 0.03, 0.4), ease: EASE }}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className={`grid w-full cursor-pointer grid-cols-1 gap-x-4 gap-y-2.5 px-4 py-3.5 text-left transition-colors hover:bg-slate-50/80 sm:px-6 lg:grid-cols-[minmax(220px,1.4fr)_minmax(200px,1.2fr)_repeat(3,minmax(90px,0.6fr))_20px] lg:items-center ${open ? "bg-slate-50/80" : ""}`}
      >
        <div className="min-w-0">
          <div className="font-semibold text-slate-900">
            {r.brand} <span className="font-normal text-slate-400">· {catLabel(r.category)}</span>
          </div>
          <div className="text-xs text-slate-500">
            {r.store.label}
            {r.store.sub && ` ${r.store.sub}`} · {r.store.region}
          </div>
        </div>
        <div>
          <div className="mb-1 flex justify-between text-[11px] text-slate-500">
            <span>
              <strong className="font-semibold text-slate-900">{dec(r.coverMonths)} meses</strong> de cobertura
            </span>
            <span>meta 4</span>
          </div>
          <div className="relative h-2 overflow-hidden rounded-full bg-slate-100">
            <motion.div initial={{ width: 0 }} animate={{ width: `${Math.max(2, coverPct)}%` }} transition={{ duration: 0.8, ease: EASE }} className="h-full rounded-full" style={{ background: coverColor }} />
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {int(r.stock)} em estoque · vende {dec(r.monthly)}/mês
          </div>
        </div>
        <Stat label="Precisa" value={int(r.need)} />
        <Stat label="Remanejar" value={int(r.transferQty)} icon={Truck} />
        <Stat label="Comprar" value={int(r.buyQty)} icon={ShoppingCart} strong={r.buyQty > 0} />
        <ChevronDown className={`hidden h-4 w-4 text-slate-400 transition-transform lg:block ${open ? "rotate-180" : ""}`} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.35, ease: EASE }} className="overflow-hidden">
            <div className="grid gap-5 bg-gradient-to-b from-slate-50/80 to-white px-4 pb-5 pt-2 sm:px-6 xl:grid-cols-2">
              <div className="rounded-2xl border border-slate-100 bg-white p-4">
                <h4 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <span className="grid h-6 w-6 place-items-center rounded-md bg-[#C4D600]/25 text-[#5b6400]">
                    <Truck className="h-3.5 w-3.5" />
                  </span>
                  Remanejar de outras lojas ({int(r.transferQty)})
                </h4>
                {r.transfers.length === 0 ? (
                  <p className="text-xs text-slate-500">Nenhuma loja da região tem sobra desses produtos acima da cobertura mínima.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <div className="mb-3 flex flex-wrap gap-1.5">
                      {byOrigin(r).map(([label, qty]) => (
                        <span key={label} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700">
                          <strong className="font-semibold">{label}</strong>
                          <ArrowRight className="h-3 w-3 text-slate-400" />
                          <span className="tabular-nums">{qty} pç</span>
                        </span>
                      ))}
                    </div>
                    <table className="w-full min-w-[420px] text-xs">
                      <thead className="text-left text-slate-400">
                        <tr>
                          <th className="py-1 pr-2 font-medium">De</th>
                          <th className="py-1 pr-2 font-medium">Produto</th>
                          <th className="py-1 pr-2 text-right font-medium">Qtd</th>
                          <th className="py-1 text-right font-medium">Cob. origem</th>
                        </tr>
                      </thead>
                      <tbody className="tabular-nums">
                        {r.transfers.slice(0, showAll ? undefined : 25).map((t) => (
                          <tr key={`${t.from}|${t.code}`} className="border-t border-slate-100">
                            <td className="py-1.5 pr-2 font-semibold text-slate-800">{t.fromLabel}</td>
                            <td className="py-1.5 pr-2 text-slate-700">
                              <span className="font-mono text-slate-400">{t.code}</span> {t.description}
                              {!t.sameProduct && <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">outro modelo</span>}
                            </td>
                            <td className="py-1.5 pr-2 text-right font-semibold text-slate-900">{t.qty}</td>
                            <td className="py-1.5 text-right text-slate-500">{t.fromCoverDays === null ? "sem venda" : `${dec(t.fromCoverDays / 30)} m`}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {r.transfers.length > 25 && !showAll && (
                      <button type="button" onClick={() => setShowAll(true)} className="mt-2 cursor-pointer text-xs font-semibold text-[#002187] hover:underline">
                        Mostrar todos os {r.transfers.length} itens
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className="rounded-2xl border border-slate-100 bg-white p-4">
                <h4 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <span className="grid h-6 w-6 place-items-center rounded-md bg-[#F7915E]/15 text-[#c2561f]">
                    <ShoppingCart className="h-3.5 w-3.5" />
                  </span>
                  Comprar ({int(r.buyQty)})
                </h4>
                {r.buy.length === 0 ? (
                  <p className="text-xs text-slate-500">O remanejamento cobre a necessidade: nada a comprar.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[380px] text-xs">
                      <thead className="text-left text-slate-400">
                        <tr>
                          <th className="py-1 pr-2 font-medium">Produto</th>
                          <th className="py-1 pr-2 text-right font-medium">Vendeu</th>
                          <th className="py-1 pr-2 text-right font-medium">Qtd</th>
                          <th className="py-1 text-right font-medium">Preço</th>
                        </tr>
                      </thead>
                      <tbody className="tabular-nums">
                        {r.buy.map((b) => (
                          <tr key={b.code} className="border-t border-slate-100">
                            <td className="py-1.5 pr-2 text-slate-700">
                              <span className="font-mono text-slate-400">{b.code}</span> {b.description}
                            </td>
                            <td className="py-1.5 pr-2 text-right">{int(b.soldHere)}</td>
                            <td className="py-1.5 pr-2 text-right font-semibold text-slate-900">{b.qty}</td>
                            <td className="py-1.5 text-right">{money(b.price)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="mt-2 text-[11px] text-slate-400">Quantidade dividida entre os modelos que a loja vendeu, na proporção das vendas. Valor a preço de venda: {money(r.buyValue)}.</p>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  );
}

function Stat({ label, value, icon: Icon, strong }: { label: string; value: string; icon?: typeof Truck; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 lg:block lg:text-right">
      <div className="flex items-center gap-1 text-[11px] uppercase tracking-wider text-slate-400 lg:hidden">
        {Icon && <Icon className="h-3 w-3" />}
        {label}
      </div>
      <div className={`text-base font-semibold tabular-nums ${strong ? "text-[#c2561f]" : "text-slate-900"}`}>{value}</div>
    </div>
  );
}
