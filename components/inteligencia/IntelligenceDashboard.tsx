"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeftRight, CalendarRange, ChartNoAxesCombined, Clock3, Database, LayoutDashboard, MapPinned, MessageCircle, Radar, RefreshCw, ScanEye, Warehouse, type LucideIcon } from "lucide-react";
import { addDays, COMPARISONS, comparisonRange, presetRange, PRESETS, todayBR, type Comparison, type Preset } from "@/lib/inteligencia/periods";
import type { Region } from "@/lib/inteligencia/types";
import { useToast } from "@/components/ToastProvider";
import { dateBR, EASE, Seg, Skel, useJson } from "@/components/inteligencia/kit";
import { OverviewTab } from "@/components/inteligencia/OverviewTab";
import { RevenueTab } from "@/components/inteligencia/RevenueTab";
import { FactorsTab } from "@/components/inteligencia/FactorsTab";
import { ReplenishTab } from "@/components/inteligencia/ReplenishTab";
import { StockTab } from "@/components/inteligencia/StockTab";
import { SummaryDialog } from "@/components/inteligencia/SummaryDialog";

export type Filters = { from: string; to: string; cmpFrom: string; cmpTo: string; comparison: Comparison; region: Region | "Todas"; query: string };
export type Tab = "visao" | "faturamento" | "motivos" | "reposicao" | "estoque";

const TABS: { value: Tab; label: string; short: string; icon: LucideIcon }[] = [
  { value: "visao", label: "Visão geral", short: "Geral", icon: LayoutDashboard },
  { value: "faturamento", label: "Faturamento das lojas", short: "Faturamento", icon: ChartNoAxesCombined },
  { value: "motivos", label: "Por que aconteceu", short: "Motivos", icon: ScanEye },
  { value: "reposicao", label: "Comprar e remanejar", short: "Reposição", icon: ArrowLeftRight },
  { value: "estoque", label: "Estoque das lojas", short: "Estoque", icon: Warehouse },
];

type Status = { salesFrom: string | null; salesTo: string | null; pendingDays: number; stockAt: string | null; lastSalesSync: string | null };

/** Só monta no navegador: "até ontem" depende do relógio de quem abre, nunca do momento do build. */
export function IntelligenceDashboard() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- primeira pintura no navegador
    setMounted(true);
  }, []);
  if (!mounted)
    return (
      <div className="space-y-4">
        <Skel className="h-[300px] rounded-[28px]" />
        <Skel className="h-12" />
      </div>
    );
  return <Panel />;
}

const ago = (iso: string | null) => {
  if (!iso) return "—";
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return "agora";
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `há ${hours} h` : new Date(iso).toLocaleDateString("pt-BR");
};

function Panel() {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("visao");
  const [preset, setPreset] = useState<Preset>("30d");
  const [custom, setCustom] = useState<[string, string]>(() => presetRange("30d"));
  const [comparison, setComparison] = useState<Comparison>("anterior");
  const [region, setRegion] = useState<Region | "Todas">("Todas");
  const [focusStore, setFocusStore] = useState<number | null>(null);
  const [reload, setReload] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const status = useJson<Status>(`/api/inteligencia/status?v=${reload}`);

  const yesterday = addDays(todayBR(), -1);
  const [from, to] = preset === "personalizado" ? custom : presetRange(preset);
  const [cmpFrom, cmpTo] = comparisonRange(from, to, comparison);
  const filters = useMemo<Filters>(
    () => ({ from, to, cmpFrom, cmpTo, comparison, region, query: `de=${from}&ate=${to}&comparar=${comparison}&v=${reload}` }),
    [from, to, cmpFrom, cmpTo, comparison, region, reload],
  );

  const setRange = (next: [string, string]) => {
    setCustom(next);
    setPreset("personalizado");
  };
  const choosePreset = (p: Preset) => {
    setPreset(p);
    if (p !== "personalizado") setCustom(presetRange(p));
  };

  const openStore = useCallback((store: number) => {
    setFocusStore(store);
    setTab("motivos");
    document.getElementById("intel-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const syncNow = async () => {
    setSyncing(true);
    try {
      const res = await fetch("/api/inteligencia/sincronizar", { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "Falha ao atualizar");
      toast.success(body.skipped ? "Já havia uma atualização em andamento: os números chegam em instantes." : "Vendas e estoque atualizados com o VMSet.");
      setReload((n) => n + 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao atualizar");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-5 pb-10">
      <Hero
        status={status.data}
        from={from}
        to={to}
        cmpFrom={cmpFrom}
        cmpTo={cmpTo}
        preset={preset}
        onPreset={choosePreset}
        onRange={setRange}
        yesterday={yesterday}
        comparison={comparison}
        onComparison={setComparison}
        region={region}
        onRegion={setRegion}
        syncing={syncing}
        onSync={syncNow}
        onSummary={() => setSummaryOpen(true)}
      />

      <nav id="intel-tabs" aria-label="Seções" className="sticky top-0 z-10 -mx-1 scroll-mt-4 px-1 py-1 lg:top-[92px] lg:compact:top-14 laptop:top-14">
        <div className="no-scrollbar flex gap-1 overflow-x-auto rounded-2xl border border-slate-200/70 bg-white/85 p-1.5 shadow-[0_8px_24px_-16px_rgba(5,22,71,0.25)] backdrop-blur-xl">
          {TABS.map((t) => {
            const on = tab === t.value;
            return (
              <button
                key={t.value}
                type="button"
                onClick={() => setTab(t.value)}
                aria-current={on ? "page" : undefined}
                className={`relative flex shrink-0 cursor-pointer items-center gap-2 rounded-xl px-3.5 py-2.5 text-[13px] font-semibold transition-colors sm:px-4 ${on ? "text-white" : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"}`}
              >
                {on && <motion.span layoutId="intel-tab" className="absolute inset-0 rounded-xl bg-gradient-to-br from-[#051647] to-[#002187] shadow-[0_6px_16px_-6px_rgba(0,33,135,0.6)]" transition={{ type: "spring", stiffness: 420, damping: 36 }} />}
                <t.icon className={`relative h-4 w-4 ${on ? "text-[#C4D600]" : ""}`} />
                <span className="relative sm:hidden">{t.short}</span>
                <span className="relative hidden sm:inline">{t.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {status.data && status.data.pendingDays > 0 && (
        <p className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <Database className="h-4 w-4 shrink-0 text-amber-500" />
          Histórico ainda sincronizando com o VMSet ({status.data.pendingDays} dias pendentes). Períodos que dependem desses dias aparecem com aviso.
        </p>
      )}

      <AnimatePresence mode="wait">
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 14, filter: "blur(6px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={{ opacity: 0, y: -8, filter: "blur(4px)" }}
          transition={{ duration: 0.35, ease: EASE }}
        >
          {tab === "visao" && <OverviewTab filters={filters} onOpenStore={openStore} onGo={setTab} />}
          {tab === "faturamento" && <RevenueTab filters={filters} onOpenStore={openStore} />}
          {tab === "motivos" && <FactorsTab filters={filters} store={focusStore} onStore={setFocusStore} />}
          {tab === "reposicao" && <ReplenishTab filters={filters} />}
          {tab === "estoque" && <StockTab filters={filters} />}
        </motion.div>
      </AnimatePresence>

      <SummaryDialog open={summaryOpen} onClose={() => setSummaryOpen(false)} />
    </div>
  );
}

function Hero(props: {
  status: Status | null;
  from: string;
  to: string;
  cmpFrom: string;
  cmpTo: string;
  preset: Preset;
  onPreset: (p: Preset) => void;
  onRange: (r: [string, string]) => void;
  yesterday: string;
  comparison: Comparison;
  onComparison: (c: Comparison) => void;
  region: Region | "Todas";
  onRegion: (r: Region | "Todas") => void;
  syncing: boolean;
  onSync: () => void;
  onSummary: () => void;
}) {
  const { status, from, to, cmpFrom, cmpTo } = props;
  const greeting = (() => {
    const h = new Date().getHours();
    return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
  })();
  const dateInput =
    "h-9 w-0 min-w-0 flex-1 cursor-pointer sm:w-[8.6rem] sm:flex-none rounded-lg border-0 bg-white/10 px-2.5 text-[13px] font-semibold tabular-nums text-white outline-none ring-1 ring-inset ring-white/15 transition [color-scheme:dark] hover:bg-white/15 focus:ring-2 focus:ring-[#C4D600]/70";

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, ease: EASE }}
      className="relative isolate overflow-hidden rounded-[28px] bg-[#051647] text-white shadow-[0_24px_60px_-28px_rgba(5,22,71,0.75)]"
    >
      {/* Fundo vivo: luzes da marca se movendo devagar, grade fina e o olho da marca com a linha de "raio X". */}
      <motion.div aria-hidden className="absolute -left-24 -top-32 -z-10 h-[420px] w-[420px] rounded-full bg-[#002187] blur-[90px]" animate={{ x: [0, 40, 0], y: [0, 30, 0] }} transition={{ duration: 14, repeat: Infinity, ease: "easeInOut" }} />
      <motion.div aria-hidden className="absolute -bottom-40 right-[10%] -z-10 h-[380px] w-[380px] rounded-full bg-[#C4D600]/25 blur-[100px]" animate={{ x: [0, -50, 0], y: [0, -20, 0] }} transition={{ duration: 18, repeat: Infinity, ease: "easeInOut" }} />
      <motion.div aria-hidden className="absolute -top-24 right-[35%] -z-10 h-[260px] w-[260px] rounded-full bg-[#F7915E]/15 blur-[90px]" animate={{ x: [0, 30, 0], y: [0, 40, 0] }} transition={{ duration: 16, repeat: Infinity, ease: "easeInOut" }} />
      <div aria-hidden className="absolute inset-0 -z-10 opacity-[0.07] [background-image:linear-gradient(rgba(255,255,255,0.6)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.6)_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(ellipse_at_70%_30%,black,transparent_75%)]" />
      {/* Radar girando devagar no canto: o "raio X" da rede (a logo já está na sidebar do CRM). */}
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 -z-10 hidden h-[340px] w-[340px] md:block">
        {[0, 1, 2, 3].map((ring) => (
          <div key={ring} className="absolute rounded-full border border-white/[0.08]" style={{ inset: `${ring * 42}px` }} />
        ))}
        <motion.div
          className="absolute inset-0 rounded-full [background:conic-gradient(from_0deg,rgba(196,214,0,0.28),rgba(196,214,0,0)_70deg,transparent_360deg)]"
          animate={{ rotate: 360 }}
          transition={{ duration: 7, repeat: Infinity, ease: "linear" }}
        />
        <motion.span className="absolute left-[30%] top-[58%] h-2 w-2 rounded-full bg-[#C4D600]" animate={{ opacity: [0.2, 1, 0.2] }} transition={{ duration: 2.4, repeat: Infinity }} />
        <motion.span className="absolute left-[62%] top-[36%] h-1.5 w-1.5 rounded-full bg-[#F7915E]" animate={{ opacity: [1, 0.2, 1] }} transition={{ duration: 3, repeat: Infinity }} />
      </div>

      <div className="relative px-5 pb-5 pt-5 sm:px-8 sm:pb-7 sm:pt-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C4D600] px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#051647]">
            <Radar className="h-3.5 w-3.5" />
            Inteligência comercial
          </span>
          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-2 rounded-full bg-white/[0.08] px-3 py-1.5 text-[11.5px] text-white/75 ring-1 ring-inset ring-white/10 md:inline-flex">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#C4D600] opacity-70" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#C4D600]" />
              </span>
              Vendas até <b className="font-semibold text-white">{status?.salesTo ? dateBR(status.salesTo) : "—"}</b>
              <span className="text-white/30">·</span>
              <Clock3 className="h-3.5 w-3.5" /> estoque {ago(status?.stockAt ?? null)}
            </span>
            <button type="button" onClick={props.onSummary} title="Resumo diário no WhatsApp" className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl bg-white/10 px-3 text-xs font-semibold text-white ring-1 ring-inset ring-white/15 transition hover:bg-white/15">
              <MessageCircle className="h-4 w-4 text-[#C4D600]" />
              <span className="hidden sm:inline">Resumo no WhatsApp</span>
            </button>
            <button type="button" onClick={props.onSync} disabled={props.syncing} title="Buscar vendas e estoque no VMSet agora" className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl bg-[#C4D600] px-3 text-xs font-bold text-[#051647] shadow-[0_6px_20px_-6px_rgba(196,214,0,0.7)] transition hover:brightness-105 disabled:cursor-wait disabled:opacity-80">
              <RefreshCw className={`h-4 w-4 ${props.syncing ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">{props.syncing ? "Atualizando…" : "Atualizar"}</span>
            </button>
          </div>
        </div>

        <div className="mt-6 max-w-2xl sm:mt-8">
          <p className="text-sm font-medium text-[#C4D600]">{greeting}! Este é o raio X da rede.</p>
          <h1 className="mt-1 text-[26px] font-semibold leading-[1.1] tracking-tight sm:text-[38px]">Faturamento, lojas e estoque em um só lugar</h1>
          <p className="mt-2 text-[13px] text-white/60 sm:text-sm">
            <span className="font-semibold text-white">
              {dateBR(from)} a {dateBR(to)}
            </span>{" "}
            comparado com {dateBR(cmpFrom)} a {dateBR(cmpTo)}
          </p>
        </div>

        <div className="mt-6 flex flex-wrap items-end gap-x-5 gap-y-3 rounded-2xl bg-white/[0.06] p-3 ring-1 ring-inset ring-white/10 backdrop-blur-md sm:p-4">
          <Group label="Período" icon={CalendarRange}>
            <Seg dark size="sm" value={props.preset} onChange={props.onPreset} options={PRESETS.map((p) => ({ value: p.value, label: p.label, title: p.title }))} />
          </Group>
          <Group label="De / até" grow>
            <div className="flex w-full items-center gap-1.5 sm:w-auto">
              <input type="date" aria-label="De" value={from} max={to} onChange={(e) => e.target.value && props.onRange([e.target.value, to])} className={dateInput} />
              <span className="text-xs text-white/40">até</span>
              <input type="date" aria-label="Até" value={to} min={from} max={props.yesterday} onChange={(e) => e.target.value && props.onRange([from, e.target.value > props.yesterday ? props.yesterday : e.target.value])} className={dateInput} />
            </div>
          </Group>
          <Group label="Comparar com">
            <Seg dark size="sm" value={props.comparison} onChange={props.onComparison} options={COMPARISONS.map((c) => ({ value: c.value, label: c.label, title: c.hint }))} />
          </Group>
          <Group label="Região" icon={MapPinned}>
            <Seg dark size="sm" value={props.region} onChange={props.onRegion} options={(["Todas", "GO", "DF", "TO"] as const).map((r) => ({ value: r, label: r }))} />
          </Group>
        </div>
      </div>
    </motion.section>
  );
}

function Group({ label, icon: Icon, grow = false, children }: { label: string; icon?: LucideIcon; grow?: boolean; children: React.ReactNode }) {
  return (
    <div className={`min-w-0 ${grow ? "w-full sm:w-auto" : ""}`}>
      <p className="mb-1.5 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-white/50">
        {Icon && <Icon className="h-3.5 w-3.5" />}
        {label}
      </p>
      {children}
    </div>
  );
}
