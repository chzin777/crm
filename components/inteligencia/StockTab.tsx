"use client";

import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { ArrowDown, ArrowUp, Boxes, Check, ChevronRight, Gauge, Minus, PackageX, RotateCw, ShoppingBag, Warehouse, type LucideIcon } from "lucide-react";
import type { CatStats, IdleItem, Page, StockReport, StoreStock } from "@/lib/inteligencia/types";
import type { Filters } from "@/components/inteligencia/IntelligenceDashboard";
import { catLabel, Chips, COLORS, dateBR, Drawer, EASE, ErrorBox, int, Kpi, Loading, money, Notice, Pager, Panel, pct, SHELF_CATEGORIES, Skel, StoreTag, th, useJson } from "@/components/inteligencia/kit";

type Status = "parada" | "abarrotada" | "acima" | "equilibrada" | "deficit";
const STATUS: Record<Status, { label: string; color: string; icon: LucideIcon; hint: string; order: number }> = {
  parada: { label: "Parada", color: COLORS.critical, icon: Minus, hint: "Tem estoque e não vendeu nada no período", order: 0 },
  abarrotada: { label: "Abarrotada", color: COLORS.serious, icon: ArrowUp, hint: "Estoque para mais que o dobro do tempo da rede", order: 1 },
  acima: { label: "Acima", color: COLORS.warning, icon: ArrowUp, hint: "Estoque 30% a 100% acima do ritmo da rede", order: 2 },
  equilibrada: { label: "Equilibrada", color: COLORS.good, icon: Check, hint: "Estoque no ritmo da rede", order: 3 },
  deficit: { label: "Déficit", color: COLORS.up, icon: ArrowDown, hint: "Vende rápido para o estoque que tem: risco de faltar produto", order: 4 },
};

type Row = StoreStock & CatStats & { cover: number; ratio: number; stockShare: number; salesShare: number; status: Status };
const giro = (sold: number, stock: number) => (sold + stock > 0 ? sold / (sold + stock) : 0);
const months = (days: number) => (Number.isFinite(days) ? `${(days / 30).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} m` : "sem venda");

function sumCats(s: StoreStock, cats: string[]): CatStats {
  const t: CatStats = { stock: 0, stockValue: 0, sold: 0, soldValue: 0, idle: 0, idleValue: 0 };
  for (const c of cats) {
    const x = s.cats[c];
    if (!x) continue;
    for (const k of Object.keys(t) as (keyof CatStats)[]) t[k] += x[k];
  }
  return t;
}

function statusOf(stock: number, sold: number, ratio: number): Status {
  if (stock > 0 && sold === 0) return "parada";
  if (ratio >= 2) return "abarrotada";
  if (ratio >= 1.3) return "acima";
  if (ratio <= 0.6) return "deficit";
  return "equilibrada";
}

/** Estoque × vendas de cada loja: parada, abarrotada, equilibrada ou em déficit, com os produtos parados. */
export function StockTab({ filters }: { filters: Filters }) {
  const { data, error, loading } = useJson<StockReport>(`/api/inteligencia/estoque?${filters.query}`);
  const [cats, setCats] = useState<string[]>(["ARMACAO", "OCULOS SOLAR"]);
  const [selected, setSelected] = useState<number | null>(null);
  const [only, setOnly] = useState<Status | null>(null);

  const rows = useMemo<Row[]>(() => {
    if (!data) return [];
    const list = data.stores
      .filter((s) => filters.region === "Todas" || s.region === filters.region)
      .map((s) => ({ s, t: sumCats(s, cats) }))
      .filter(({ t }) => t.stock > 0 || t.sold > 0);
    const netStock = list.reduce((a, { t }) => a + t.stock, 0);
    const netSold = list.reduce((a, { t }) => a + t.sold, 0);
    const netCover = netSold > 0 ? netStock / (netSold / data.days) : Infinity;
    return list
      .map(({ s, t }) => {
        const cover = t.sold > 0 ? t.stock / (t.sold / data.days) : t.stock > 0 ? Infinity : 0;
        const ratio = Number.isFinite(netCover) && netCover > 0 ? cover / netCover : 1;
        return { ...s, ...t, cover, ratio, stockShare: netStock ? t.stock / netStock : 0, salesShare: netSold ? t.sold / netSold : 0, status: statusOf(t.stock, t.sold, ratio) };
      })
      .sort((a, b) => STATUS[a.status].order - STATUS[b.status].order || (Number.isFinite(b.cover) ? b.cover : 1e9) - (Number.isFinite(a.cover) ? a.cover : 1e9));
  }, [data, cats, filters.region]);

  if (error) return <ErrorBox message={error} />;
  if (!data) return <Loading text="Carregando estoque das lojas…" />;

  const stock = rows.reduce((s, r) => s + r.stock, 0);
  const stockValue = rows.reduce((s, r) => s + r.stockValue, 0);
  const sold = rows.reduce((s, r) => s + r.sold, 0);
  const idleValue = rows.reduce((s, r) => s + r.idleValue, 0);
  const cover = sold > 0 ? stock / (sold / data.days) : Infinity;
  const maxCover = Math.max(1, ...rows.map((r) => (Number.isFinite(r.cover) ? r.cover : 0)));
  const maxShare = Math.max(0.01, ...rows.map((r) => Math.max(r.stockShare, r.salesShare)));
  const counts = rows.reduce<Record<Status, number>>((acc, r) => ({ ...acc, [r.status]: acc[r.status] + 1 }), { parada: 0, abarrotada: 0, acima: 0, equilibrada: 0, deficit: 0 });
  const visible = only ? rows.filter((r) => r.status === only) : rows;
  const selectedRow = rows.find((r) => r.code === selected) ?? null;
  const toggleCat = (c: string) => setCats((prev) => (prev.includes(c) ? (prev.length > 1 ? prev.filter((x) => x !== c) : prev) : [...prev, c]));

  return (
    <div className={`space-y-5 transition-opacity duration-300 ${loading ? "opacity-60" : ""}`}>
      {!data.data.complete && <Notice tone="warn">Há dias do período ainda sincronizando: as vendas podem estar incompletas.</Notice>}
      <Chips options={SHELF_CATEGORIES} selected={cats} onToggle={toggleCat} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={Boxes} label="Estoque nas lojas" value={stock} format={(n) => `${int(n)} pç`} sub={<span>{money(stockValue)} a preço de venda</span>} />
        <Kpi icon={ShoppingBag} tone="lime" label={`Vendido em ${data.days} dias`} value={sold} format={(n) => `${int(n)} pç`} sub={<span>{dateBR(data.from)} a {dateBR(data.to)}</span>} delay={0.05} />
        <Kpi icon={Gauge} tone="orange" label="Cobertura da rede" value={0} format={() => months(cover)} text={months(cover)} sub={<span>tempo para vender o estoque no ritmo atual</span>} delay={0.1} />
        <Kpi icon={RotateCw} tone="blue" label="Giro do estoque" value={giro(sold, stock)} format={(n) => pct(n)} sub={<span>{money(idleValue)} em códigos que não venderam na loja</span>} delay={0.15} />
      </div>

      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        {(Object.keys(STATUS) as Status[]).map((s, i) => {
          const st = STATUS[s];
          const on = only === s;
          return (
            <motion.button
              key={s}
              type="button"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.1 + i * 0.05, ease: EASE }}
              whileTap={{ scale: 0.96 }}
              onClick={() => setOnly(on ? null : s)}
              title={st.hint}
              aria-pressed={on}
              className={`flex shrink-0 cursor-pointer items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-left transition ${on ? "border-[#051647] bg-[#051647] text-white shadow-md" : "border-slate-200/70 bg-white text-slate-700 hover:border-slate-300"}`}
            >
              <span className="grid h-7 w-7 place-items-center rounded-lg" style={{ background: `${st.color}22`, color: st.color }}>
                <st.icon className="h-4 w-4" strokeWidth={2.5} />
              </span>
              <span>
                <span className="block text-lg font-semibold leading-none tabular-nums">{counts[s]}</span>
                <span className={`text-[11px] ${on ? "text-white/70" : "text-slate-500"}`}>{st.label}</span>
              </span>
            </motion.button>
          );
        })}
      </div>

      <Panel
        icon={Warehouse}
        title="Estoque × vendas por loja"
        subtitle="Cobertura = estoque atual ÷ média de vendas do período. A situação compara cada loja com a cobertura da rede. Toque numa loja para ver os produtos parados."
        actions={
          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[4px]" style={{ background: COLORS.brand2 }} />% do estoque
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[4px]" style={{ background: COLORS.orange }} />% das vendas
            </span>
          </div>
        }
        delay={0.1}
      >
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-y border-slate-100 bg-slate-50/60 text-left">
                <th className={`${th} pl-6`}>Loja</th>
                <th className={th}>Situação</th>
                <th className={`${th} text-right`}>Estoque</th>
                <th className={`${th} text-right`}>Vendeu</th>
                <th className={th}>Cobertura</th>
                <th className={th}>Estoque × vendas na rede</th>
                <th className={`${th} pr-6 text-right`}>Giro</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r, i) => (
                <motion.tr
                  key={r.code}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, delay: Math.min(i * 0.02, 0.4), ease: EASE }}
                  onClick={() => setSelected(r.code)}
                  className="group cursor-pointer border-b border-slate-100 transition-colors last:border-0 hover:bg-[#002187]/[0.03]"
                >
                  <td className="py-3 pl-6 pr-3">
                    <StoreTag label={r.label} sub={r.sub} region={r.region} />
                  </td>
                  <td className="px-3 py-3">
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    <span className="font-semibold text-slate-900">{int(r.stock)}</span>
                    <div className="text-[11px] text-slate-400">{money(r.stockValue)}</div>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    <span className="font-semibold text-slate-900">{int(r.sold)}</span>
                    <div className="text-[11px] text-slate-400">{money(r.soldValue)}</div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-2">
                      <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
                        <motion.div initial={{ width: 0 }} animate={{ width: `${Number.isFinite(r.cover) ? Math.max(3, (r.cover / maxCover) * 100) : 100}%` }} transition={{ duration: 0.8, ease: EASE }} className="h-full rounded-full" style={{ background: STATUS[r.status].color }} />
                      </div>
                      <span className="text-xs tabular-nums text-slate-700">{months(r.cover)}</span>
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex w-48 flex-col gap-1" title={`Estoque: ${pct(r.stockShare)} da rede · Vendas: ${pct(r.salesShare)} da rede`}>
                      <ShareBar value={r.stockShare} max={maxShare} color={COLORS.brand2} />
                      <ShareBar value={r.salesShare} max={maxShare} color={COLORS.orange} />
                    </div>
                  </td>
                  <td className="py-3 pl-3 pr-6 text-right">
                    <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-slate-900">
                      {pct(giro(r.sold, r.stock))}
                      <ChevronRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#002187]" />
                    </span>
                  </td>
                </motion.tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="divide-y divide-slate-100 md:hidden">
          {visible.map((r) => (
            <li key={r.code}>
              <button type="button" onClick={() => setSelected(r.code)} className="w-full cursor-pointer px-4 py-3.5 text-left active:bg-slate-50">
                <div className="flex items-start justify-between gap-2">
                  <StoreTag label={r.label} sub={r.sub} region={r.region} />
                  <StatusBadge status={r.status} />
                </div>
                <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
                  <Mini label="Estoque" value={int(r.stock)} />
                  <Mini label="Vendeu" value={int(r.sold)} />
                  <Mini label="Cobertura" value={months(r.cover)} />
                </div>
              </button>
            </li>
          ))}
        </ul>
      </Panel>

      <Drawer
        open={!!selectedRow}
        onClose={() => setSelected(null)}
        title={selectedRow?.label ?? ""}
        subtitle={selectedRow?.sub}
        badge={selectedRow && <StatusBadge status={selectedRow.status} dark />}
      >
        {selectedRow && <StoreDetail row={selectedRow} cats={cats} filters={filters} days={data.days} />}
      </Drawer>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-2.5 py-2 ring-1 ring-inset ring-slate-100">
      <div className="text-[10px] uppercase tracking-wider text-slate-400">{label}</div>
      <div className="font-semibold tabular-nums text-slate-900">{value}</div>
    </div>
  );
}

function ShareBar({ value, max, color }: { value: number; max: number; color: string }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 flex-1">
        <motion.div initial={{ width: 0 }} animate={{ width: `${Math.max(1, (value / max) * 100)}%` }} transition={{ duration: 0.8, ease: EASE }} className="h-1.5 rounded-r-[4px]" style={{ background: color }} />
      </div>
      <span className="w-10 text-right text-[11px] tabular-nums text-slate-500">{pct(value)}</span>
    </div>
  );
}

function StatusBadge({ status, dark = false }: { status: Status; dark?: boolean }) {
  const s = STATUS[status];
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${dark ? "bg-white/15 text-white" : "bg-white text-slate-700 ring-1 ring-inset ring-slate-200"}`} title={s.hint}>
      <s.icon className="h-3.5 w-3.5" strokeWidth={2.5} style={{ color: dark ? undefined : s.color }} />
      {s.label}
    </span>
  );
}

function StoreDetail({ row, cats, filters, days }: { row: Row; cats: string[]; filters: Filters; days: number }) {
  const [page, setPage] = useState(1);
  const idle = useJson<Page<IdleItem>>(`/api/inteligencia/estoque/parados?${filters.query}&loja=${row.code}&categorias=${encodeURIComponent(cats.join(","))}&pagina=${page}&tamanho=20`);
  return (
    <>
      <div className="grid grid-cols-3 gap-2">
        <Mini label="Estoque" value={`${int(row.stock)} pç`} />
        <Mini label={`Vendeu ${days}d`} value={`${int(row.sold)} pç`} />
        <Mini label="Cobertura" value={months(row.cover)} />
      </div>
      <div className="overflow-hidden rounded-2xl border border-slate-100">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="bg-slate-50/80 text-left">
              <th className={`${th} pl-4`}>Categoria</th>
              <th className={`${th} text-right`}>Estoque</th>
              <th className={`${th} text-right`}>Vendeu</th>
              <th className={`${th} text-right`}>Cobertura</th>
              <th className={`${th} pr-4 text-right`}>Giro</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {cats
              .map((c) => ({ c, s: row.cats[c] }))
              .filter((x) => x.s)
              .map(({ c, s }) => (
                <tr key={c} className="border-t border-slate-100">
                  <td className="py-2 pl-4 pr-3 font-medium text-slate-800">{catLabel(c)}</td>
                  <td className="px-3 py-2 text-right">{int(s.stock)}</td>
                  <td className="px-3 py-2 text-right">{int(s.sold)}</td>
                  <td className="px-3 py-2 text-right">{months(s.sold > 0 ? s.stock / (s.sold / days) : s.stock > 0 ? Infinity : 0)}</td>
                  <td className="py-2 pl-3 pr-4 text-right">{pct(giro(s.sold, s.stock))}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-start gap-3">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-rose-500/10 text-rose-600">
          <PackageX className="h-4 w-4" />
        </span>
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Produtos parados (sem venda nesta loja no período)</h3>
          <p className="text-xs text-slate-500">Do maior valor para o menor. &ldquo;Vende na região&rdquo; = peças desse código vendidas nas outras lojas da região: candidatas a remanejar.</p>
        </div>
      </div>
      {idle.error && <ErrorBox message={idle.error} />}
      {idle.data && (
        <div className={`overflow-hidden rounded-2xl border border-slate-100 transition-opacity ${idle.loading ? "opacity-60" : ""}`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-xs">
              <thead>
                <tr className="bg-slate-50/80 text-left text-slate-400">
                  <th className="px-4 py-2 font-medium">Produto</th>
                  <th className="px-2 py-2 text-right font-medium">Qtd</th>
                  <th className="px-2 py-2 text-right font-medium">Valor</th>
                  <th className="px-4 py-2 text-right font-medium">Vende na região</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {idle.data.items.map((i) => (
                  <tr key={i.code} className="border-t border-slate-100">
                    <td className="px-4 py-2">
                      <span className="font-mono text-slate-400">{i.code}</span> <span className="text-slate-800">{i.description}</span>
                    </td>
                    <td className="px-2 py-2 text-right">{int(i.qty)}</td>
                    <td className="px-2 py-2 text-right">{money(i.value)}</td>
                    <td className={`px-4 py-2 text-right ${i.soldRegion > 0 ? "font-semibold text-intel-up" : "text-slate-400"}`}>{i.soldRegion > 0 ? int(i.soldRegion) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={idle.data.page} size={idle.data.size} total={idle.data.total} onPage={setPage} />
        </div>
      )}
      {!idle.data && !idle.error && <Skel className="h-40" />}
    </>
  );
}
