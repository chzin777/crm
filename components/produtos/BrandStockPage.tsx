"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowLeft, Boxes, ChevronRight, PackageSearch, Search, Store, Tags, Wallet, Warehouse } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { FormSelect } from "@/components/FormSelect";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Bar, catLabel, Chips, downloadCsv, Drawer, Empty, ErrorBox, GhostButton, int, Kpi, Loading, money, moneyFull, Pager, Panel, pct, round2, Seg, Skel, th, useJson } from "@/components/inteligencia/kit";
import { BRAND_STOCK_CATEGORIES, filterCells, groupCells, type BrandStockCell, type BrandStockProduct, type BrandStockReport } from "@/lib/inteligencia/brand-stock";
import type { Page } from "@/lib/inteligencia/types";

const ALL_STORES = "Todas as lojas";
const ALL_BRANDS = "Todas as marcas";
const ALL_REGIONS = "Todas as regiões";
const PAGE_SIZE = 50;

type View = "brand" | "store";
type Sort = "qty" | "value" | "spread";
const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Estoque das lojas ativas por marca (dados do VMSet): quanto cada marca tem, em quais lojas e quais produtos. */
export function BrandStockPage() {
  const { data, error } = useJson<BrandStockReport>("/api/produtos/estoque-marcas");
  const [view, setView] = useState<View>("brand");
  const [categories, setCategories] = useState<string[]>(["ARMACAO", "OCULOS SOLAR"]);
  const [region, setRegion] = useState("");
  const [store, setStore] = useState<number | null>(null);
  const [brand, setBrand] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>("qty");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);

  const storeNames = useMemo(() => new Map((data?.stores ?? []).map((s) => [String(s.code), s.sub ? `${s.label} · ${s.sub}` : s.label])), [data]);
  const cells = useMemo(() => (data ? filterCells(data, { categories, region, store, brand }) : []), [data, categories, region, store, brand]);
  const brands = useMemo(() => [...new Set((data?.cells ?? []).map((c) => c.brand))].sort((a, b) => a.localeCompare(b, "pt-BR")), [data]);
  const rows = useMemo(() => groupCells(cells, view).sort((a, b) => b[sort] - a[sort] || b.qty - a.qty), [cells, view, sort]);

  const nameOf = (key: string, by: View = view) => (by === "brand" ? key : (storeNames.get(key) ?? `Loja ${key}`));
  const header = (
    <PageHeader
      back={
        <Link href="/produtos" className="mb-1 inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-slate-500 hover:text-[#002187]">
          <ArrowLeft className="h-3.5 w-3.5" /> Catálogo de Produtos
        </Link>
      }
      title="Estoque por marca"
      description="Quanto cada marca tem disponível nas lojas ativas. Valores a preço de venda."
      meta={data?.stockAt ? `Saldo do VMSet de ${new Date(data.stockAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` : undefined}
    />
  );
  if (error) return <div className="space-y-5">{header}<ErrorBox message={error} /></div>;
  if (!data) return <div className="space-y-5">{header}<Loading text="Carregando o estoque das lojas…" /></div>;

  const qty = rows.reduce((sum, r) => sum + r.qty, 0);
  const value = rows.reduce((sum, r) => sum + r.value, 0);
  const brandCount = new Set(cells.map((c) => c.brand)).size;
  const storeCount = new Set(cells.map((c) => c.store)).size;
  const term = fold(search.trim());
  const visible = term ? rows.filter((r) => fold(nameOf(r.key)).includes(term)) : rows;
  const shown = visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const max = Math.max(1, ...rows.map((r) => (sort === "value" ? r.value : r.qty)));
  const regions = [...new Set(data.stores.map((s) => s.region as string))];
  const storeOptions = data.stores.filter((s) => !region || s.region === region);
  const total = (r: { qty: number; value: number }) => (sort === "value" ? (value ? r.value / value : 0) : qty ? r.qty / qty : 0);
  const change = (action: () => void) => {
    action();
    setPage(1);
  };
  const toggleCategory = (c: string) => change(() => setCategories((prev) => (prev.includes(c) ? (prev.length > 1 ? prev.filter((x) => x !== c) : prev) : [...prev, c])));

  const exportCsv = () => {
    const keys = new Set(visible.map((r) => r.key));
    const lines = cells
      .filter((c) => keys.has(String(c[view])))
      .sort((a, b) => a.brand.localeCompare(b.brand, "pt-BR") || a.store - b.store)
      .map((c) => [c.brand, nameOf(String(c.store), "store"), catLabel(c.category), round2(c.qty), round2(c.value)]);
    downloadCsv("estoque-por-marca.csv", ["Marca", "Loja", "Categoria", "Peças disponíveis", "Valor a preço de venda (R$)"], lines);
  };

  return (
    <div className="min-w-0 space-y-5">
      {header}

      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <SearchableSelect label="Marca" value={brand || ALL_BRANDS} options={[ALL_BRANDS, ...brands]} onChange={(v) => change(() => setBrand(v === ALL_BRANDS ? "" : v))} />
          <SearchableSelect
            label="Loja"
            value={store ? nameOf(String(store), "store") : ALL_STORES}
            options={[ALL_STORES, ...storeOptions.map((s) => nameOf(String(s.code), "store"))]}
            onChange={(v) => change(() => setStore(storeOptions.find((s) => nameOf(String(s.code), "store") === v)?.code ?? null))}
          />
          <FormSelect
            label="Região"
            value={region || ALL_REGIONS}
            options={[ALL_REGIONS, ...regions]}
            onChange={(v) =>
              change(() => {
                setRegion(v === ALL_REGIONS ? "" : v);
                setStore(null);
              })
            }
          />
        </div>
        <Chips options={BRAND_STOCK_CATEGORIES} selected={categories} onToggle={toggleCategory} />
      </section>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={Boxes} label="Peças disponíveis" value={qty} format={int} />
        <Kpi icon={Wallet} tone="lime" label="Valor em estoque" value={value} format={money} sub={<span>a preço de venda</span>} />
        <Kpi icon={Tags} tone="orange" label="Marcas com estoque" value={brandCount} format={int} />
        <Kpi icon={Store} label="Lojas com estoque" value={storeCount} format={int} sub={<span>de {data.stores.length} ativas</span>} />
      </div>

      <Panel
        icon={Warehouse}
        title={view === "brand" ? "Marcas" : "Lojas"}
        subtitle={view === "brand" ? "Clique na marca para ver em quais lojas ela está e quais são os produtos." : "Clique na loja para ver as marcas e os produtos que ela tem."}
        actions={
          <>
            <Seg<View> size="sm" value={view} options={[{ value: "brand", label: "Por marca" }, { value: "store", label: "Por loja" }]} onChange={(v) => change(() => { setView(v); setSearch(""); })} />
            <Seg<Sort> size="sm" value={sort} options={[{ value: "qty", label: "Peças" }, { value: "value", label: "Valor" }, { value: "spread", label: view === "brand" ? "Nº de lojas" : "Nº de marcas" }]} onChange={(v) => change(() => setSort(v))} />
            <GhostButton onClick={exportCsv} disabled={!visible.length}>Exportar planilha</GhostButton>
          </>
        }
      >
        <div className="px-4 pb-3 sm:px-6">
          <label className="relative block max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input type="search" value={search} onChange={(e) => change(() => setSearch(e.target.value))} placeholder={view === "brand" ? "Buscar marca" : "Buscar loja"} aria-label={view === "brand" ? "Buscar marca" : "Buscar loja"} className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-[#002187] focus:ring-2 focus:ring-[#002187]/10" />
          </label>
        </div>
        {shown.length === 0 ? (
          <Empty icon={PackageSearch} title="Nenhum estoque encontrado" text="Mude a categoria, a loja ou a busca." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-[13px]">
              <thead>
                <tr className="border-y border-slate-100 bg-slate-50/60 text-left">
                  <th className={`${th} pl-6`}>{view === "brand" ? "Marca" : "Loja"}</th>
                  <th className={`${th} text-right`}>Peças</th>
                  <th className={`${th} text-right`}>Valor</th>
                  <th className={th}>{sort === "value" ? "% do valor" : "% das peças"}</th>
                  <th className={`${th} text-right`}>{view === "brand" ? "Lojas" : "Marcas"}</th>
                  <th className={`${th} pr-6 text-right`}>{view === "brand" ? "Média por loja" : "Média por marca"}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.key} tabIndex={0} onClick={() => setSelected(r.key)} onKeyDown={(e) => e.key === "Enter" && setSelected(r.key)} className="group cursor-pointer border-b border-slate-100 transition-colors last:border-0 hover:bg-[#002187]/[0.03] focus-visible:outline-2 focus-visible:outline-[#002187]">
                    <td className="py-3 pl-6 pr-3 font-semibold text-slate-900">{nameOf(r.key)}</td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums text-slate-900">{int(r.qty)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-700">{moneyFull(r.value)}</td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2">
                        <Bar className="h-2 max-w-32" value={sort === "value" ? r.value : r.qty} max={max} />
                        <span className="text-xs tabular-nums text-slate-600">{pct(total(r))}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-700">{r.spread}</td>
                    <td className="py-3 pl-3 pr-6 text-right">
                      <span className="inline-flex items-center gap-1 tabular-nums text-slate-700">
                        {(r.qty / r.spread).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}
                        <ChevronRight className="h-4 w-4 text-slate-300 group-hover:text-[#002187]" />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={page} size={PAGE_SIZE} total={visible.length} onPage={setPage} />
      </Panel>

      <Drawer open={selected !== null} onClose={() => setSelected(null)} title={selected === null ? "" : nameOf(selected)} subtitle={categories.map((c) => catLabel(c)).join(", ")}>
        {selected !== null && (
          <Detail
            key={`${view}:${selected}`}
            cells={cells.filter((c) => String(c[view]) === selected)}
            by={view === "brand" ? "store" : "brand"}
            nameOf={nameOf}
            brand={view === "brand" ? selected : brand}
            store={view === "store" ? Number(selected) : store}
            region={region}
            categories={categories}
          />
        )}
      </Drawer>
    </div>
  );
}

/** Distribuição (lojas da marca ou marcas da loja) e os produtos com saldo. */
function Detail({ cells, by, nameOf, brand, store, region, categories }: { cells: BrandStockCell[]; by: View; nameOf: (key: string, by: View) => string; brand: string; store: number | null; region: string; categories: string[] }) {
  const [tab, setTab] = useState<"split" | "products">("split");
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ categorias: categories.join(","), pagina: String(page) });
  if (brand) params.set("marca", brand);
  if (store) params.set("loja", String(store));
  if (region) params.set("regiao", region);
  const { data, error, loading } = useJson<Page<BrandStockProduct>>(tab === "products" ? `/api/produtos/estoque-marcas/itens?${params}` : null);
  const rows = groupCells(cells, by);
  const max = rows[0]?.qty ?? 1;
  const qty = rows.reduce((sum, r) => sum + r.qty, 0);
  const value = rows.reduce((sum, r) => sum + r.value, 0);

  return (
    <>
      <p className="text-sm text-slate-600">
        <b className="text-slate-900">{int(qty)}</b> peças, <b className="text-slate-900">{moneyFull(value)}</b> a preço de venda
      </p>
      <Seg value={tab} options={[{ value: "split", label: by === "store" ? `Lojas (${rows.length})` : `Marcas (${rows.length})` }, { value: "products", label: "Produtos" }]} onChange={setTab} />
      {tab === "split" && (
        <ul className="divide-y divide-slate-100">
          {rows.map((r) => (
            <li key={r.key} className="space-y-1.5 py-2.5">
              <div className="flex items-baseline justify-between gap-3 text-[13px]">
                <span className="min-w-0 truncate font-semibold text-slate-900">{nameOf(r.key, by)}</span>
                <span className="shrink-0 tabular-nums text-slate-600"><b className="text-slate-900">{int(r.qty)}</b> pç · {moneyFull(r.value)}</span>
              </div>
              <Bar value={r.qty} max={max} />
            </li>
          ))}
        </ul>
      )}
      {tab === "products" && error && <ErrorBox message={error} />}
      {tab === "products" && !error && !data && <Skel className="h-64" />}
      {tab === "products" && !error && data && (
        <div className={loading ? "opacity-60" : ""}>
          <ul className="divide-y divide-slate-100">
            {data.items.map((p) => (
              <li key={p.code} className="flex items-start justify-between gap-3 py-2.5 text-[13px]">
                <div className="min-w-0">
                  <p className="break-words font-semibold text-slate-900">{p.description}</p>
                  <p className="text-xs text-slate-500">cód. {p.code} · {p.brand} · {catLabel(p.category)}</p>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <p className="font-semibold text-slate-900">{int(p.qty)} pç{!store && ` em ${p.stores} ${p.stores === 1 ? "loja" : "lojas"}`}</p>
                  <p className="text-xs text-slate-500">{moneyFull(p.price)}</p>
                </div>
              </li>
            ))}
          </ul>
          <Pager page={data.page} size={data.size} total={data.total} onPage={setPage} />
        </div>
      )}
    </>
  );
}
