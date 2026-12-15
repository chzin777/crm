"use client";

import { memo, useEffect, useMemo, useState } from "react";
import { BadgeCheck, Download, Loader2, MapPin, Package, Tags, UserRound } from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import { useToast } from "@/components/ToastProvider";
import { FilterSelect, SegmentedControl } from "@/components/dashboard/DashboardKit";
import { ItemMultiSelect } from "@/components/sales-live/ItemMultiSelect";
import { StoreMultiSelect } from "@/components/sales-live/StoreMultiSelect";
import { MAX_PERIOD_DAYS, periodRange, validPeriod, type LiveSnapshot, type PeriodPreset } from "@/lib/sales-live/feed";
import { ordersInStores, placeOptions, scopeStores, storeInPlace } from "@/lib/sales-live/filters";
import { EMPTY_ITEM_FILTER, itemFilterOptions, type ItemFilter } from "@/lib/sales-live/item-filter";
import { ordersOfSellers, salesReportFile, salesReportRows, sellerOptions, withOnlineProductNames } from "@/lib/sales-live/export";

type Network = "propria" | "franquias" | "ecommerce";
type SalesData = Pick<LiveSnapshot, "orders" | "stores">;
/** data: vendas que a tela já tem desse período e rede (o modal abre sem baixar de novo); null = ainda não carregadas. */
export type ExportInitial = { network: Network; period: PeriodPreset; from: string; to: string; stores: string[]; place: string; sellers: string[]; items: ItemFilter; data: SalesData | null };
const reportData = (network: string, data: SalesData): SalesData => ({ stores: data.stores, orders: network === "ecommerce" ? withOnlineProductNames(data.orders) : data.orders });
/** Espera antes de consultar: trocar datas em sequência faz uma consulta só. */
const FETCH_DELAY_MS = 250;

const NETWORKS: { value: Network; label: string }[] = [
  { value: "propria", label: "Rede própria" },
  { value: "franquias", label: "Franquias" },
  { value: "ecommerce", label: "Ecommerce" },
];
const PERIODS: { value: PeriodPreset; label: string }[] = [
  { value: "today", label: "Hoje" },
  { value: "week", label: "Esta semana" },
  { value: "month", label: "Este mês" },
  { value: "custom", label: "Personalizado" },
];
const FULL_PANEL = "right-0 w-full";
const labelClass = "mb-1.5 block text-[11px] font-semibold text-slate-500 dark:text-slate-400";
const dateClass = "h-10 cursor-pointer rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-800 outline-none focus:border-[#002187] dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100 dark:[color-scheme:dark] dark:focus:border-[#C4D600]";

/**
 * Modal "Exportar relatório" do /vendas/ao-vivo: abre com os filtros da tela e gera o .xlsx por loja, vendedor e produto.
 * memo: a página atrás redesenha a cada segundo (relógio); o modal só quando algo dele muda.
 */
export const ExportReportDialog = memo(function ExportReportDialog({ initial, today, onClose }: { initial: ExportInitial; today: string; onClose: () => void }) {
  const toast = useToast();
  const [network, setNetwork] = useState(initial.network);
  const [period, setPeriod] = useState(initial.period);
  const [custom, setCustom] = useState({ from: initial.from, to: initial.to });
  const [stores, setStores] = useState(initial.stores);
  const [place, setPlace] = useState(initial.place);
  const [sellers, setSellers] = useState(initial.sellers);
  const [items, setItems] = useState(initial.items);
  const [result, setResult] = useState<{ key: string; data?: SalesData; error?: string } | null>(() =>
    initial.data ? { key: `${initial.network}|${initial.from}|${initial.to}|0`, data: reportData(initial.network, initial.data) } : null);
  const [attempt, setAttempt] = useState(0);
  const [exporting, setExporting] = useState(false);

  const { from, to } = period === "custom" ? custom : periodRange(period, today);
  const valid = validPeriod(from, to);
  const key = valid ? `${network}|${from}|${to}|${attempt}` : "";

  const current = key && result?.key === key ? result : null;
  const missing = !!key && !current;
  useEffect(() => {
    if (!missing) return;
    const [net, start, end] = key.split("|");
    const controller = new AbortController();
    const timer = window.setTimeout(() => void fetch(`/api/vendas/ao-vivo?from=${start}&to=${end}${net === "propria" ? "" : `&network=${net}`}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as { data?: LiveSnapshot; error?: string };
        if (!response.ok || !body.data) throw new Error(body.error ?? "Não foi possível carregar as vendas do período.");
        setResult({ key, data: reportData(net, body.data) });
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setResult({ key, error: cause instanceof Error ? cause.message : "Sem conexão." });
      }), FETCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [key, missing]);

  const snapshot = current?.data ?? null;
  const loading = valid && !current;

  const storeList = useMemo(() => {
    const totals = new Map<string, { amount: number; orders: number }>();
    for (const order of snapshot?.orders ?? []) {
      const entry = totals.get(order.store) ?? { amount: 0, orders: 0 };
      entry.amount += order.amount;
      entry.orders += 1;
      totals.set(order.store, entry);
    }
    return (snapshot?.stores ?? []).filter((item) => storeInPlace(item.state, place)).map((item) => ({ ...item, ...(totals.get(item.store) ?? { amount: 0, orders: 0 }) }));
  }, [snapshot, place]);
  const places = useMemo(() => placeOptions(snapshot?.stores ?? []), [snapshot]);
  const storeOrders = useMemo(() => (snapshot ? ordersInStores(snapshot.orders, scopeStores(stores, place, snapshot.stores)) : []), [snapshot, stores, place]);
  const sellerList = useMemo(() => sellerOptions(storeOrders), [storeOrders]);
  const itemOptions = useMemo(() => itemFilterOptions(ordersOfSellers(storeOrders, sellers), items), [storeOrders, sellers, items]);
  const rows = useMemo(() => (snapshot ? salesReportRows(snapshot.orders, snapshot.stores, { stores, place, sellers, items }) : []), [snapshot, stores, place, sellers, items]);
  const units = rows.reduce((sum, row) => sum + row.quantity, 0);

  const clear = () => {
    setStores([]);
    setPlace("");
    setSellers([]);
    setItems(EMPTY_ITEM_FILTER);
  };
  const pickNetwork = (next: Network) => {
    if (next === network) return;
    // Outra rede tem outras lojas, vendedores e produtos.
    clear();
    setNetwork(next);
  };
  const pickPeriod = (next: PeriodPreset) => {
    if (next === "custom" && valid) setCustom({ from, to });
    setPeriod(next);
  };
  const pickPlace = (next: string) => {
    setPlace(next);
    if (next) setStores((selected) => selected.filter((code) => storeInPlace(snapshot?.stores.find((item) => item.store === code)?.state, next)));
  };
  const pickItems = (field: keyof ItemFilter, next: string[]) => setItems((selected) => ({ ...selected, [field]: next }));

  const download = async () => {
    setExporting(true);
    try {
      const file = await salesReportFile(rows);
      const url = URL.createObjectURL(new Blob([file], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `vendas-${network}-${from}${from === to ? "" : `-a-${to}`}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast.success("Relatório exportado", `${rows.length.toLocaleString("pt-BR")} linhas na planilha.`);
      onClose();
    } catch {
      toast.error("Relatório não exportado", "Não foi possível gerar a planilha. Tente de novo.");
      setExporting(false);
    }
  };

  return (
    <EntityDialog titleId="exportar-vendas" title="Exportar relatório" description="Planilha com loja, vendedor, produto e quantidade vendida. Escolha o que deve entrar." onClose={onClose} size="panel" plainOverlay>
      <div className="custom-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
        <div>
          <span className={labelClass}>Rede</span>
          <SegmentedControl<Network> label="Rede do relatório" value={network} onChange={pickNetwork} options={NETWORKS} />
        </div>
        <div>
          <span className={labelClass}>Período</span>
          <SegmentedControl<PeriodPreset> label="Período do relatório" value={period} onChange={pickPeriod} options={PERIODS} />
          {period === "custom" && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <label className="flex items-center gap-1.5">Início<input type="date" value={custom.from} max={custom.to || today} onChange={(event) => setCustom((value) => ({ ...value, from: event.target.value }))} className={dateClass} /></label>
              <label className="flex items-center gap-1.5">Fim<input type="date" value={custom.to} min={custom.from || undefined} max={today} onChange={(event) => setCustom((value) => ({ ...value, to: event.target.value }))} className={dateClass} /></label>
              {!valid && <span role="alert" className="text-red-600 dark:text-red-400">Escolha início e fim (até {MAX_PERIOD_DAYS} dias).</span>}
            </div>
          )}
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Filtros</span>
            <button type="button" onClick={clear} className="cursor-pointer rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white">Limpar filtros</button>
          </div>
          <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
            <StoreMultiSelect options={storeList} selected={stores} onChange={setStores} panelClassName={FULL_PANEL} />
            <ItemMultiSelect icon={UserRound} noun="vendedor" plural="vendedores" allLabel="Todos os vendedores" options={sellerList} selected={sellers} onChange={setSellers} panelClassName={FULL_PANEL} />
            <ItemMultiSelect icon={Package} noun="produto, modelo ou referência" plural="produtos" allLabel="Todos os produtos" options={itemOptions.products} selected={items.products} onChange={(next) => pickItems("products", next)} panelClassName={FULL_PANEL} />
            <ItemMultiSelect icon={BadgeCheck} noun="marca" plural="marcas" options={itemOptions.brands} selected={items.brands} onChange={(next) => pickItems("brands", next)} panelClassName={FULL_PANEL} />
            <ItemMultiSelect icon={Tags} noun="categoria" plural="categorias" options={itemOptions.categories} selected={items.categories} onChange={(next) => pickItems("categories", next)} panelClassName={FULL_PANEL} />
            {(places.length > 0 || place) && (
              <div className="min-w-0 [&>button]:w-full [&>button]:max-w-none">
                <FilterSelect icon={MapPin} label="Estado ou região do relatório" allLabel="Todos os estados" value={place} options={places} onChange={pickPlace} />
              </div>
            )}
          </div>
        </div>
      </div>
      <footer className="mt-4 flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-white/10">
        <div className="min-w-0 text-xs text-slate-500 dark:text-slate-400" aria-live="polite">
          {loading ? (
            <span className="flex items-center gap-1.5"><Loader2 className="h-4 w-4 animate-spin" />Carregando as vendas...</span>
          ) : current?.error ? (
            <span role="alert" className="text-red-600 dark:text-red-400">{current.error} <button type="button" onClick={() => setAttempt((value) => value + 1)} className="cursor-pointer font-semibold underline">Tentar de novo</button></span>
          ) : !valid ? null : rows.length ? (
            <span><strong className="tabular-nums text-slate-800 dark:text-slate-100">{rows.length.toLocaleString("pt-BR")}</strong> {rows.length === 1 ? "linha" : "linhas"} · <strong className="tabular-nums text-slate-800 dark:text-slate-100">{units.toLocaleString("pt-BR")}</strong> un. vendidas (devoluções não descontadas)</span>
          ) : (
            <span>Nenhuma venda com esses filtros.</span>
          )}
        </div>
        <button type="button" onClick={() => void download()} disabled={!rows.length || exporting} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-[#051647] px-4 text-sm font-semibold text-white shadow-sm hover:bg-[#002187] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#C4D600] dark:text-[#051647]">
          {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}Exportar XLSX
        </button>
      </footer>
    </EntityDialog>
  );
});
