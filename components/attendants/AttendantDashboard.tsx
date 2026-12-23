"use client";

import { PageHeader, pagePrimaryButton, pageSecondaryButton } from "@/components/PageHeader";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  Activity, AlertTriangle, ArrowLeft, BadgeCheck, CalendarDays, Check, ChevronRight, CircleDollarSign, ClipboardList, Coins, Flag, Gauge, LoaderCircle, MessageCircleHeart, MessagesSquare,
  Percent, Receipt, Search, Settings2, ShieldAlert, Store, Target, Trophy, UserRound, Users, X,
} from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import { ChartTooltip, DateRange, EmptyState, FilterSelect, KpiCard, Pagination, PanelHeader, RefreshButton, SegmentedControl, cardClass, chartTheme } from "@/components/dashboard/DashboardKit";
import { useCrmTheme } from "@/hooks/useCrmTheme";
import { useToast } from "@/components/ToastProvider";
import { remainingLabel, type GoalStatus, type ItemCategory } from "@/lib/attendants/performance";
import { goalFormErrors, goalNumber } from "@/lib/attendants/goal-input";
import { rewardError, rewardFor, toNextReward, type RewardMode, type RewardRule } from "@/lib/attendants/reward";
import { buildAttendantPipeline, dashboardSections, orderHeadline, rankLabel, SECTION_LABELS, type DashboardSection, type TeamRow } from "@/lib/attendants/board";
import { formatPhoneIntl } from "@/lib/chat/phone";
import { usePhoneDisplay } from "@/hooks/usePhoneDisplay";

type Settings = { attributionWindowDays: 7 | 15; commissionMode: RewardMode; commissionValue: number; commissionStep: number | null };
type Item = {
  id: string;
  category: ItemCategory;
  conversationId: string;
  saleKey: string | null;
  customerName: string;
  customerPhone: string | null;
  attendantId: string | null;
  attendantName: string;
  orderNumber: string | null;
  invoiceNumber: string | null;
  attendanceAt: string;
  orderDate: string | null;
  saleDate: string | null;
  store: string | null;
  seller: string | null;
  netAmount: number | null;
  reward: number | null;
  aiStatus: string;
  aiQualified: boolean | null;
  aiConfidence: number | null;
  aiSummary: string | null;
  targetStore: string | null;
  manualDecision: boolean | null;
  reviewNote: string | null;
};
type Goal = {
  month: string;
  salesTarget: number | null;
  revenueTarget: number | null;
  validSales: number;
  revenue: number;
  percent: number | null;
  salesPercent: number | null;
  revenuePercent: number | null;
  salesRemaining: number | null;
  revenueRemaining: number | null;
  businessDaysLeft: number;
  businessDaysElapsed: number;
  currentSalesPerDay: number;
  requiredSalesPerDay: number | null;
  currentRevenuePerDay: number;
  requiredRevenuePerDay: number | null;
  reward: number;
  status: GoalStatus;
  rule: RewardRule | null;
};
type Payload = {
  view: "manager" | "attendant";
  me: { id: string; name: string };
  scope: { attendantId: string | null; attendantName: string | null };
  period: { from: string; to: string; today: string };
  settings: Settings;
  canReview: boolean;
  canConfigure?: boolean;
  attendants: { id: string; name: string }[];
  stores: string[];
  storeLabels?: Record<string, string>;
  team: TeamRow[];
  kpis: {
    attendances: number;
    qualifiedAttendances: number; validSales: number; revenue: number; conversionRate: number | null; averageTicket: number | null; commissionForecast: number;
    negotiation: { total: number; awaitingPurchase: number; analyzing: number };
    nps: { responses: number; average: number | null; promotersPercent: number | null; nps: number | null };
  };
  goal: Goal;
  goalInput: { salesTarget: number | null; revenueTarget: number | null; reward: RewardRule | null } | null;
  evolution: { day: string; attendances: number; sales: number; revenue: number }[];
  ranking: { store: string; sales: number; revenue: number }[];
  items: Item[];
};
type Detail = {
  id: string;
  saleKey: string | null;
  customerName: string;
  phone: string;
  orderNumber: string | null;
  invoiceNumber: string | null;
  attendanceAt: string;
  saleDate: string | null;
  store: string | null;
  seller: string | null;
  netAmount: number | null;
  aiStatus: string;
  aiQualified: boolean | null;
  aiConfidence: number | null;
  aiSummary: string | null;
  targetStore: string | null;
  manualDecision: boolean | null;
  reviewNote: string | null;
  messages: { id: string; author: string; attendant: boolean; authorName: string | null; text: string; transcription: string | null; hasAttachment: boolean; createdAt: string }[];
  orderLines: { type: string | null; productCode: string | null; description: string | null; brand: string | null; category: string | null; quantity: number | null; amount: number | null }[];
};

type RangePreset = "today" | "week" | "month" | "custom";
type Tab = "sales" | "negotiation" | "audit";

const PAGE_SIZE = 12;
const brToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const shiftDay = (day: string, count: number) => new Date(Date.parse(`${day}T12:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10);
const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
const money = (value: number | null | undefined) => (value === null || value === undefined ? "—" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value));
const decimal = (value: number, digits = 1) => value.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: digits });
const shortDay = (day: string | null) => (day ? `${day.slice(8, 10)}/${day.slice(5, 7)}` : "—");
const dateTime = (value: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(value));
const monthName = (month: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
export const ruleLabel = (rule: RewardRule | null) => {
  if (!rule) return "regra de cada atendente";
  if (rule.mode === "block") return `${money(rule.value)} a cada ${money(rule.step)} vendidos no mês`;
  return rule.mode === "sale" ? `${money(rule.value)} por venda validada` : `${decimal(rule.value, 2)}% do faturamento validado`;
};
/** Número salvo → texto do campo no formato brasileiro ("10.000", "0,5"). */
const fieldNumber = (value: number | null | undefined) => (value === null || value === undefined ? "" : value.toLocaleString("pt-BR", { maximumFractionDigits: 4 }));
/** Exemplo na tela: quanto a regra paga com um faturamento do mês. */
function BlockExample({ value, step, revenue }: { value: string; step: string; revenue?: string }) {
  const rule: RewardRule = { mode: "block", value: goalNumber(value) ?? Number.NaN, step: goalNumber(step) };
  if (rewardError("block", rule.value, rule.step ?? null)) return null;
  const target = goalNumber(revenue ?? "");
  const example = target && target > 0 ? target : rule.step! * 3.5;
  return <p className="rounded-lg bg-[#C4D600]/15 px-3 py-2 text-xs text-[#051647] dark:text-slate-100">Exemplo: vendendo <strong>{money(example)}</strong> no mês, ganha <strong>{money(rewardFor(rule, { validSales: 0, revenue: example }))}</strong>. Só conta bloco completo, e a soma recomeça todo mês.</p>;
}

function presetRange(preset: RangePreset) {
  const today = brToday();
  if (preset === "today") return { from: today, to: today };
  if (preset === "week") {
    const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
    return { from: shiftDay(today, weekday === 0 ? -6 : 1 - weekday), to: today };
  }
  return { from: monthStart(today), to: today };
}

const STATUS: Record<GoalStatus, { label: string; className: string }> = {
  achieved: { label: "Meta batida", className: "bg-[#C4D600] text-[#051647]" },
  on_track: { label: "No ritmo", className: "bg-emerald-500/15 text-emerald-700 ring-1 ring-emerald-500/30 dark:text-emerald-300" },
  behind: { label: "Abaixo do ritmo", className: "bg-[#F7915E]/15 text-[#c2551f] ring-1 ring-[#F7915E]/40 dark:text-[#F7915E]" },
  no_goal: { label: "Sem meta", className: "bg-slate-500/10 text-slate-600 ring-1 ring-slate-500/20 dark:text-slate-300" },
};

function verdict(item: Pick<Item, "aiStatus" | "aiQualified" | "manualDecision">) {
  if (item.manualDecision === true) return { label: "Aprovado pelo gestor", tone: "ok" as const };
  if (item.manualDecision === false) return { label: "Reprovado pelo gestor", tone: "bad" as const };
  if (item.aiStatus === "pending" || item.aiStatus === "processing") return { label: "IA analisando", tone: "wait" as const };
  if (item.aiStatus === "failed") return { label: "Falha na análise", tone: "bad" as const };
  return item.aiQualified ? { label: "Validado pela IA", tone: "ok" as const } : { label: "Interação superficial", tone: "bad" as const };
}
const VERDICT_CLASS = {
  ok: "bg-[#002187]/10 text-[#002187] ring-[#002187]/20 dark:text-[#eaf28b]",
  wait: "bg-slate-500/10 text-slate-600 ring-slate-500/20 dark:text-slate-300",
  bad: "bg-rose-500/10 text-rose-700 ring-rose-500/20 dark:text-rose-300",
};

export function AttendantDashboard() {
  const { isDark } = useCrmTheme();
  const phoneDisplay = usePhoneDisplay();
  const [preset, setPreset] = useState<RangePreset>("month");
  const [range, setRange] = useState(() => presetRange("month"));
  const [attendantId, setAttendantId] = useState("");
  const [store, setStore] = useState("");
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [section, setSection] = useState<DashboardSection>("resumo");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const [savingReview, setSavingReview] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const router = useRouter();
  // Metas de atendentes ficam centralizadas em /vendas/metas (visão "Atendentes"), junto com as de vendedores.
  const openGoals = () => router.push(`/vendas/metas?ver=atendentes${data?.goal.month ? `&mes=${data.goal.month}` : ""}`);
  const [rulesOpen, setRulesOpen] = useState(false);
  const toast = useToast();
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [bulkNote, setBulkNote] = useState("");
  const [bulkBusy, setBulkBusy] = useState<"approve" | "reject" | null>(null);
  const [confirmReject, setConfirmReject] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const query = new URLSearchParams({ from: range.from, to: range.to });
      if (attendantId) query.set("attendantId", attendantId);
      if (store) query.set("store", store);
      const response = await fetch(`/api/atendentes?${query}`, { cache: "no-store" });
      const payload = await response.json() as Payload | { error?: string };
      if (!response.ok || !("items" in payload)) throw new Error("error" in payload && payload.error ? payload.error : "Não foi possível carregar o painel.");
      setData(payload);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível carregar o painel.");
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [range.from, range.to, attendantId, store]);

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const timer = window.setInterval(() => void load(true), 60_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);

  const manager = data?.view === "manager";
  // Ações separadas em /permissoes: auditar (aprovar/reprovar) e configurar (metas e regras).
  const canReview = data?.canReview === true;
  const canConfigure = data?.canConfigure === true;
  const focusId = data?.scope.attendantId ?? null;
  // Abas por perfil: atendente (só os próprios dados), gestor na visão geral ou focado num atendente.
  const sections = dashboardSections({ manager, attendantId: focusId, canReview });
  const activeSection: DashboardSection = sections.includes(section) ? section : sections[0];
  const tab: Tab = activeSection === "auditoria" ? "audit" : "sales";
  const pipeline = useMemo(() => (data && focusId ? buildAttendantPipeline(data.items, focusId) : []), [data, focusId]);
  const goToSection = (next: DashboardSection) => { setSection(next); setPage(1); setSearch(""); clearSelection(); };
  const focusAttendant = (id: string) => { setAttendantId(id); setSection("resumo"); setPage(1); clearSelection(); };
  const tabs = useMemo(() => {
    const items = data?.items ?? [];
    return {
      sales: items.filter((item) => item.category === "confirmed" || item.category === "validating"),
      negotiation: items.filter((item) => item.category === "negotiation"),
      audit: items.filter((item) => item.category === "discarded"),
    };
  }, [data]);
  const visible = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("pt-BR");
    return term ? tabs[tab].filter((item) => [item.customerName, item.attendantName, item.store, item.seller, item.orderNumber].some((value) => value?.toLocaleLowerCase("pt-BR").includes(term))) : tabs[tab];
  }, [tabs, tab, search]);
  const paged = visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  // Seleção em massa (só gestor): vale apenas para vendas atribuídas (com pedido) visíveis no filtro atual.
  const selectable = useMemo(() => (canReview ? visible.filter((item) => item.saleKey) : []), [canReview, visible]);
  const selectedItems = useMemo(() => selectable.filter((item) => selected.has(item.id)), [selectable, selected]);
  const selectedTotal = selectedItems.reduce((sum, item) => sum + (item.netAmount ?? 0), 0);
  const allSelected = selectable.length > 0 && selectedItems.length === selectable.length;
  const clearSelection = () => { setSelected(new Set()); setConfirmReject(false); setBulkNote(""); };
  const toggleOne = (id: string) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(selectable.map((item) => item.id)));

  async function bulkReview(approved: boolean) {
    if (!selectedItems.length) return;
    if (!approved && !confirmReject) { setConfirmReject(true); return; }
    setBulkBusy(approved ? "approve" : "reject");
    try {
      const response = await fetch("/api/atendentes/attributions/bulk-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedItems.map((item) => item.id), approved, note: bulkNote }),
      });
      const payload = await response.json() as { data?: { updated: number; points: number }; error?: string };
      if (!response.ok || !payload.data) throw new Error(payload.error ?? "Não foi possível salvar a revisão em lote.");
      const { updated, points } = payload.data;
      toast.success(
        `${updated} atendimento${updated === 1 ? "" : "s"} ${approved ? "aprovado" : "reprovado"}${updated === 1 ? "" : "s"} com sucesso`,
        points ? `Brasil Points: ${points} lançamento${points === 1 ? "" : "s"} ${approved ? "de crédito" : "de estorno"}.` : "Meta, faturamento e premiação já atualizados.",
      );
      clearSelection();
      await load(true);
    } catch (reason) {
      toast.error("Revisão em lote não concluída", reason instanceof Error ? reason.message : "Tente novamente.");
    } finally {
      setBulkBusy(null);
    }
  }

  const choosePreset = (value: RangePreset) => {
    setPreset(value);
    if (value !== "custom") setRange(presetRange(value));
    setPage(1);
  };

  async function openDetail(item: Item) {
    setOpening(item.id);
    setReviewNote("");
    try {
      const response = await fetch(`/api/atendentes/${item.id}`, { cache: "no-store" });
      const payload = await response.json() as { data?: Detail; error?: string };
      if (!response.ok || !payload.data) throw new Error(payload.error ?? "Não foi possível abrir os detalhes.");
      setDetail(payload.data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível abrir os detalhes.");
    } finally {
      setOpening(null);
    }
  }

  async function saveReview(approved: boolean) {
    if (!detail) return;
    setSavingReview(true);
    try {
      const response = await fetch(`/api/atendentes/${detail.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approved, note: reviewNote }) });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Não foi possível salvar a revisão.");
      setDetail({ ...detail, manualDecision: approved, reviewNote: reviewNote.trim() || null });
      setReviewNote("");
      await load(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar a revisão.");
    } finally {
      setSavingReview(false);
    }
  }

  async function refreshAttributions() {
    setSyncing(true);
    try {
      const response = await fetch("/api/atendentes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(range) });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Não foi possível atualizar as atribuições.");
      await load(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível atualizar as atribuições.");
    } finally {
      setSyncing(false);
    }
  }

  const title = !data ? "Desempenho de Atendentes" : manager ? "Performance & Auditoria de Atendentes" : "Meu Desempenho & Metas";
  const subtitle = !data ? "" : manager
    ? `${data.scope.attendantName ?? "Todos os atendentes"} · vendas do VMSET originadas no WhatsApp, metas e auditoria da IA`
    : `Olá, ${data.me.name.split(" ")[0]} · suas vendas, metas e premiação do mês`;
  const kpis = data?.kpis;

  return (
    <main className="w-full min-w-0 space-y-5 pb-24">
      <PageHeader title={title} description={subtitle}>
        {canConfigure && (
          <>
            <button type="button" onClick={() => setRulesOpen(true)} className={pageSecondaryButton}>
              <Settings2 className="h-4 w-4" /> Regras
            </button>
            <button type="button" onClick={openGoals} title="As metas de atendentes e vendedores ficam em Vendas › Metas" className={pagePrimaryButton}>
              <Target className="h-4 w-4" /> Metas em Vendas › Metas
            </button>
          </>
        )}
      </PageHeader>

      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl<RangePreset> label="Período" value={preset} onChange={choosePreset} options={[{ value: "today", label: "Hoje" }, { value: "week", label: "Esta semana" }, { value: "month", label: "Este mês" }, { value: "custom", label: "Personalizado" }]} />
        {preset === "custom" && <DateRange start={range.from} end={range.to} max={brToday()} onChange={({ start, end }) => { setRange({ from: start, to: end }); setPage(1); }} />}
        <FilterSelect icon={Store} label="Loja de destino" allLabel="Todas as lojas" value={store} onChange={(value) => { setStore(value); setPage(1); }} options={(data?.stores ?? []).map((code) => ({ value: code, label: data?.storeLabels?.[code] ?? `Loja ${code}` }))} />
        {manager && <FilterSelect icon={Users} label="Atendente" allLabel="Visão geral (todos)" value={attendantId} onChange={(value) => focusAttendant(value)} options={(data?.attendants ?? []).map((item) => ({ value: item.id, label: item.name }))} />}
        <RefreshButton loading={loading || syncing} onClick={() => (canReview ? void refreshAttributions() : void load())} />
      </div>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">{error}</div>}

      {!data && loading ? (
        <div className="flex h-64 items-center justify-center"><LoaderCircle className="h-6 w-6 animate-spin text-[#002187] dark:text-[#C4D600]" aria-label="Carregando" /></div>
      ) : data && kpis ? (
        <>
          {manager && focusId && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#002187]/15 bg-[#002187]/[0.04] px-4 py-3 dark:border-[#C4D600]/20 dark:bg-[#C4D600]/[0.06]">
              <p className="min-w-0 text-sm text-slate-700 dark:text-slate-200">
                <UserRound className="mr-1.5 inline h-4 w-4 align-[-3px] text-[#002187] dark:text-[#C4D600]" />
                Focando em <strong className="break-words text-[#051647] dark:text-white">{data.scope.attendantName ?? "atendente"}</strong>: métricas, meta, vendas e pipeline só deste atendente.
              </p>
              <button type="button" onClick={() => focusAttendant("")} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-[#051647] hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 dark:text-white dark:hover:bg-white/10">
                <ArrowLeft className="h-3.5 w-3.5" /> Voltar à visão geral
              </button>
            </div>
          )}

          <SegmentedControl<DashboardSection>
            label="Seções"
            value={activeSection}
            onChange={goToSection}
            options={sections.map((value) => ({
              value,
              label: value === "vendas" ? `${SECTION_LABELS[value]} (${tabs.sales.length})` : value === "auditoria" ? `${SECTION_LABELS[value]} (${tabs.audit.length})` : value === "pipeline" ? `${SECTION_LABELS[value]} (${pipeline.reduce((sum, column) => sum + column.cards.length, 0)})` : SECTION_LABELS[value],
            }))}
          />

          {activeSection === "pipeline" && (
            <AttendantPipeline columns={pipeline} openingId={opening} onOpen={(id) => { const item = data.items.find((entry) => entry.id === id); if (item) void openDetail(item); }} />
          )}

          {activeSection === "resumo" && (<>
          <GoalHero goal={data.goal} manager={manager} scopeName={data.scope.attendantName} onConfigure={canConfigure ? openGoals : undefined} />

          <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <KpiCard icon={BadgeCheck} tone="emerald" label="Vendas geradas" value={kpis.validSales.toLocaleString("pt-BR")} hint="Vendas validadas no VMSet originadas nos atendimentos" meta={<span className="tabular-nums">{money(kpis.revenue)} convertido</span>} />
            <KpiCard icon={Users} tone="indigo" label="Atendimentos" value={kpis.attendances.toLocaleString("pt-BR")} hint="Conversas atendidas no período (qualificados = atendimento real)" meta={<span className="tabular-nums">{kpis.qualifiedAttendances} qualificados · {kpis.negotiation.awaitingPurchase} aguardando compra</span>} />
            <KpiCard icon={Percent} tone="violet" label="Conversão real" value={kpis.conversionRate === null ? "—" : `${decimal(kpis.conversionRate)}%`} hint="Atendimentos qualificados que viraram venda no VMSet" meta="qualificados que compraram" />
            <KpiCard icon={Receipt} tone="sky" label="Ticket médio" value={money(kpis.averageTicket)} hint="Valor médio por venda originada no atendimento" meta="por venda validada" />
            <KpiCard icon={MessageCircleHeart} tone="amber" label="NPS do atendimento" value={kpis.nps.average === null ? "—" : decimal(kpis.nps.average)} hint="Nota média (0 a 10) das pesquisas respondidas no período" meta={kpis.nps.responses ? <span className="tabular-nums">{decimal(kpis.nps.promotersPercent ?? 0)}% promotores · {kpis.nps.responses} {kpis.nps.responses === 1 ? "resposta" : "respostas"}</span> : "sem respostas no período"} />
          </section>

          {manager && !focusId && <TeamRanking rows={data.team} onFocus={focusAttendant} />}

          <section className="grid gap-4 xl:grid-cols-3">
            <div className={`${cardClass} min-w-0 p-4 sm:p-5 xl:col-span-2`}>
              <PanelHeader icon={Activity} tone="indigo" title="Evolução no período" subtitle="Atendimentos por dia × vendas convertidas (pela data da nota)" />
              <EvolutionChart data={data.evolution} isDark={isDark} />
            </div>
            <div className={`${cardClass} min-w-0 p-4 sm:p-5`}>
              <PanelHeader icon={Trophy} tone="amber" title="Lojas que mais fecharam" subtitle="Clientes encaminhados que compraram" />
              {data.ranking.length ? (
                <ol className="space-y-3">
                  {data.ranking.map((entry, index) => {
                    const top = data.ranking[0].sales || 1;
                    return (
                      <li key={entry.store} className="min-w-0">
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                          <span className="min-w-0 truncate font-medium text-slate-700 dark:text-slate-200"><span className="mr-1.5 tabular-nums text-slate-400">{index + 1}.</span>Loja {entry.store}</span>
                          <span className="shrink-0 tabular-nums text-slate-500 dark:text-slate-400"><strong className="text-slate-900 dark:text-white">{entry.sales}</strong> · {money(entry.revenue)}</span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/5"><div className="h-full rounded-full bg-[#002187] dark:bg-[#C4D600]" style={{ width: `${Math.max(6, entry.sales / top * 100)}%` }} /></div>
                      </li>
                    );
                  })}
                </ol>
              ) : <EmptyState icon={Store} title="Nenhuma venda ainda" text="As lojas aparecem quando um cliente atendido comprar." />}
            </div>
          </section>
          </>)}

          {(activeSection === "vendas" || activeSection === "auditoria") && (
          <section className={`${cardClass} min-w-0 p-4 sm:p-5`}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <PanelHeader
                icon={tab === "sales" ? BadgeCheck : ShieldAlert}
                tone={tab === "sales" ? "emerald" : "amber"}
                title={tab === "sales" ? "Vendas geradas pelo atendimento" : "Auditoria IA / descartados"}
                subtitle={manager && !focusId ? "Todos os atendentes" : data.scope.attendantName ?? data.me.name}
              />
              <label className="relative min-w-0 flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Buscar cliente, loja, vendedor..." aria-label="Buscar" className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-[#002187] dark:border-white/10 dark:bg-white/5 dark:text-white dark:focus:border-[#C4D600]" />
              </label>
            </div>
            <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
              {tab === "sales" ? "Vendas faturadas no VMSet atribuídas ao atendimento. Só as validadas contam na meta e na premiação."
                : "Conversas que não contaram como atendimento qualificado e o motivo apontado pela IA ou pelo gestor."}
            </p>
            {selectable.length > 0 && paged.length > 0 && (
              <label className="mb-1 flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-white/[0.03]">
                <input type="checkbox" checked={allSelected} ref={(node) => { if (node) node.indeterminate = selectedItems.length > 0 && !allSelected; }} onChange={toggleAll} className="h-5 w-5 shrink-0 cursor-pointer rounded accent-[#002187] dark:accent-[#C4D600]" />
                Selecionar todos do filtro ({selectable.length})
              </label>
            )}
            {paged.length ? (
              <ul className="divide-y divide-slate-100 dark:divide-white/5">
                {paged.map((item) => (
                  <ItemRow
                    key={item.id}
                    item={item}
                    tab={tab}
                    showAttendant={manager && !focusId}
                    opening={opening === item.id}
                    onOpen={() => void openDetail(item)}
                    selection={canReview && item.saleKey ? { checked: selected.has(item.id), onToggle: () => toggleOne(item.id) } : undefined}
                  />
                ))}
              </ul>
            ) : (
              <EmptyState icon={tab === "sales" ? BadgeCheck : ShieldAlert} title="Nada por aqui" text={search ? "Nenhum item corresponde à busca." : "Sem registros nesta aba para o período e filtros escolhidos."} />
            )}
            {visible.length > PAGE_SIZE && <Pagination page={page} pageSize={PAGE_SIZE} total={visible.length} noun="itens" onChange={setPage} />}
            {selectedItems.length > 0 && (
              // Barra de ações em massa: fica presa no rodapé da tela enquanto a lista está visível (desktop e celular).
              <div role="region" aria-label="Ações em massa" className="sticky bottom-3 z-20 mt-4 flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-2xl backdrop-blur sm:flex-row sm:flex-wrap sm:items-center dark:border-white/10 dark:bg-[#07194f]/95">
                <p className="min-w-0 flex-1 text-sm text-slate-700 dark:text-slate-200">
                  <strong className="text-[#051647] dark:text-white">{selectedItems.length} atendimento{selectedItems.length === 1 ? "" : "s"} selecionado{selectedItems.length === 1 ? "" : "s"}</strong>
                  <span className="block text-xs tabular-nums text-slate-500 dark:text-slate-400">{money(selectedTotal)} líquidos</span>
                </p>
                <input value={bulkNote} onChange={(event) => setBulkNote(event.target.value)} maxLength={500} placeholder={confirmReject ? "Motivo da reprovação (opcional)" : "Justificativa (opcional)"} aria-label="Justificativa" className="h-11 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-[#002187] sm:w-56 dark:border-white/10 dark:bg-white/5 dark:text-white" />
                <div className="grid grid-cols-2 gap-2 sm:flex">
                  <button type="button" onClick={() => void bulkReview(true)} disabled={bulkBusy !== null} className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60">
                    {bulkBusy === "approve" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Aprovar selecionados
                  </button>
                  <button type="button" onClick={() => void bulkReview(false)} disabled={bulkBusy !== null} className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-60">
                    {bulkBusy === "reject" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}{confirmReject ? "Confirmar reprovação" : "Reprovar selecionados"}
                  </button>
                  <button type="button" onClick={clearSelection} disabled={bulkBusy !== null} className="col-span-2 inline-flex h-11 cursor-pointer items-center justify-center rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5">Limpar seleção</button>
                </div>
              </div>
            )}
          </section>
          )}
        </>
      ) : null}

      {detail && (
        <EntityDialog titleId="attendance-detail-title" title={detail.customerName} description={detail.saleKey ? `Pedido ${detail.orderNumber ? `#${detail.orderNumber}` : "—"} · Loja ${detail.store ?? "—"}${detail.phone ? ` · ${phoneDisplay.show(detail.phone, formatPhoneIntl)}` : ""}` : `Atendimento sem compra registrada${detail.phone ? ` · ${phoneDisplay.show(detail.phone, formatPhoneIntl)}` : ""}`} size="center" fixedHeight onClose={() => setDetail(null)}>
          {/* Modal centralizado com altura e largura fixas: abas no topo, conteúdo rolável e ações do gestor sempre visíveis no rodapé. */}
          <DetailTabs key={detail.id} detail={detail} />
          {canReview && detail.saleKey && (
            <footer className="mt-4 flex shrink-0 flex-wrap items-center gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
              <input value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} maxLength={500} placeholder="Justificativa (opcional)" className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
              <button type="button" onClick={() => void saveReview(true)} disabled={savingReview} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#C4D600] px-4 text-sm font-bold text-[#051647] hover:bg-[#CFDB6D] disabled:opacity-60"><Check className="h-4 w-4" />Aprovar</button>
              <button type="button" onClick={() => void saveReview(false)} disabled={savingReview} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-rose-200 px-4 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/30"><X className="h-4 w-4" />Reprovar</button>
            </footer>
          )}
        </EntityDialog>
      )}

      {rulesOpen && data && canConfigure && (
        <RulesDialog settings={data.settings} onClose={() => setRulesOpen(false)} onSaved={async () => { setRulesOpen(false); await refreshAttributions(); }} />
      )}
    </main>
  );
}

/* ------------------------------------------------------------------ */
/* Card hero da meta                                                   */
/* ------------------------------------------------------------------ */

function GoalHero({ goal, manager, scopeName, onConfigure }: { goal: Goal; manager: boolean; scopeName: string | null; onConfigure?: () => void }) {
  const status = STATUS[goal.status];
  const percent = goal.percent ?? 0;
  const bySales = goal.salesTarget !== null;
  const nextReward = toNextReward(goal.rule, goal.revenue);
  const left = remainingLabel(goal, money);
  return (
    <section className="relative overflow-hidden rounded-2xl bg-[#051647] p-5 text-white shadow-[0_16px_40px_-20px_rgba(5,22,71,0.8)] sm:p-6">
      <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-[#C4D600]/15 blur-3xl" />
      <div className="relative flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#C4D600]"><Flag className="h-3.5 w-3.5" /> Meta de {monthName(goal.month)}{manager ? ` · ${scopeName ?? "equipe"}` : ""}</p>
          <p className="mt-1 break-words text-lg font-semibold sm:text-xl">{left}</p>
        </div>
        <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${status.className}`}>{status.label}</span>
      </div>

      {goal.status === "no_goal" ? (
        <div className="relative mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/5 p-4 text-sm text-white/80">
          <span>{manager ? "Defina a meta de vendas e/ou faturamento para acompanhar o progresso e o ritmo diário." : "Sua meta do mês ainda não foi definida pelo gestor. Seus resultados continuam contando normalmente."}</span>
          {onConfigure && <button type="button" onClick={onConfigure} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#C4D600] px-3 py-2 text-xs font-bold text-[#051647] hover:bg-[#d4e33a]"><Target className="h-3.5 w-3.5" /> Definir Meta</button>}
        </div>
      ) : (
        <div className="relative mt-4">
          <div className="flex items-end justify-between gap-3">
            <p className="tabular-nums"><span className="text-4xl font-bold tracking-tight">{decimal(percent, 0)}%</span><span className="ml-2 text-sm text-white/70">{bySales ? `${goal.validSales} de ${goal.salesTarget} vendas` : `${money(goal.revenue)} de ${money(goal.revenueTarget)}`}</span></p>
            {bySales && goal.revenueTarget !== null && <p className="text-right text-xs tabular-nums text-white/70">Faturamento: {money(goal.revenue)} / {money(goal.revenueTarget)} ({decimal(goal.revenuePercent ?? 0, 0)}%)</p>}
          </div>
          <div className="mt-2 h-3 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(100, percent))} aria-label="Progresso da meta">
            <div className="h-full rounded-full bg-[#C4D600] transition-[width] duration-700" style={{ width: `${Math.min(100, percent)}%` }} />
          </div>
        </div>
      )}

      <div className="relative mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <HeroStat icon={Coins} label="Premiação acumulada (estimada)" value={money(goal.reward)} hint={nextReward === null ? ruleLabel(goal.rule) : `faltam ${money(nextReward)} para +${money(goal.rule?.value)}`} highlight />
        <HeroStat icon={Gauge} label="Ritmo atual" value={bySales ? `${decimal(goal.currentSalesPerDay)} vendas/dia` : `${money(goal.currentRevenuePerDay)}/dia`} hint={`${goal.businessDaysElapsed} ${goal.businessDaysElapsed === 1 ? "dia útil" : "dias úteis"} no mês`} />
        <HeroStat icon={Target} label="Média necessária" value={goal.status === "no_goal" ? "—" : bySales ? `${decimal(goal.requiredSalesPerDay ?? 0)} vendas/dia útil` : `${money(goal.requiredRevenuePerDay)}/dia útil`} hint={goal.status === "achieved" ? "meta já alcançada" : "para bater a meta"} />
        <HeroStat icon={CalendarDays} label="Dias úteis restantes" value={String(goal.businessDaysLeft)} hint="contando hoje (seg. a sáb.)" />
      </div>
    </section>
  );
}

function HeroStat({ icon: Icon, label, value, hint, highlight = false }: { icon: React.ElementType; label: string; value: string; hint: string; highlight?: boolean }) {
  return (
    <div className={`min-w-0 rounded-xl p-3 ${highlight ? "bg-[#C4D600]/15 ring-1 ring-[#C4D600]/40" : "bg-white/5"}`}>
      <p className="flex items-center gap-1.5 text-[11px] text-white/70"><Icon className="h-3.5 w-3.5 shrink-0" /><span className="min-w-0 truncate">{label}</span></p>
      <p className={`mt-1 truncate text-base font-semibold tabular-nums sm:text-lg ${highlight ? "text-[#C4D600]" : ""}`}>{value}</p>
      <p className="mt-0.5 truncate text-[11px] text-white/60">{hint}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Ranking da equipe (gestor) e pipeline do atendente                  */
/* ------------------------------------------------------------------ */

const GOAL_BAR: Record<GoalStatus, string> = { achieved: "bg-[#C4D600]", on_track: "bg-emerald-500", behind: "bg-[#F7915E]", no_goal: "bg-slate-300 dark:bg-slate-600" };

/** Medalha das 3 primeiras posições (paleta oficial); demais ficam neutras. */
const RANK_BADGE = [
  "bg-[#C4D600] text-[#051647]",
  "bg-[#002187] text-white dark:bg-sky-500",
  "bg-[#F7915E] text-white",
];
const RANK_COLUMNS = "md:grid-cols-[44px_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,.7fr)_minmax(0,.8fr)_minmax(0,1.3fr)_16px]";

function TeamRanking({ rows, onFocus }: { rows: TeamRow[]; onFocus: (id: string) => void }) {
  const attention = rows.filter((row) => row.attention).length;
  return (
    <section aria-label="Ranking da equipe" className={`${cardClass} min-w-0 p-4 sm:p-5`}>
      <PanelHeader icon={Trophy} tone="indigo" title="Ranking da equipe" subtitle={`Ordenado por faturamento gerado no período · toque num atendente para ver só os dados dele${attention ? ` · ${attention} precisa${attention === 1 ? "" : "m"} de acompanhamento` : ""}`} />
      {rows.length ? (
        <div role="table" aria-label="Ranking por faturamento" className="min-w-0">
          <div role="row" className={`hidden gap-3 border-b border-slate-200 px-2 pb-2 text-[10px] font-bold uppercase tracking-wide text-slate-400 md:grid dark:border-white/10 ${RANK_COLUMNS}`}>
            <span role="columnheader">Pos.</span><span role="columnheader">Atendente</span><span role="columnheader" className="text-right">Faturamento</span><span role="columnheader" className="text-right">Vendas</span><span role="columnheader" className="text-right">Conversão</span><span role="columnheader">Meta do mês</span><span role="columnheader" className="sr-only">Abrir</span>
          </div>
          <ol className="divide-y divide-slate-100 dark:divide-white/5">
            {rows.map((row, index) => {
              const percent = Math.min(100, row.goalPercent ?? 0);
              const scored = row.revenue > 0 || row.validSales > 0;
              return (
                <li key={row.id}>
                  <button type="button" onClick={() => onFocus(row.id)} className={`grid w-full min-w-0 cursor-pointer grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-xl px-2 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.03] ${RANK_COLUMNS}`}>
                    <span className={`grid h-8 w-8 place-items-center rounded-full text-xs font-bold tabular-nums ${scored && index < 3 ? RANK_BADGE[index] : "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-300"}`}>{rankLabel(index + 1)}</span>
                    <div className="min-w-0">
                      <p className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-[#051647] dark:text-white">
                        <span className="min-w-0 truncate">{row.name}</span>
                        {row.attention && <span title="Abaixo do ritmo da meta ou com conversão bem abaixo da equipe" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#F7915E]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#c2551f] dark:text-[#F7915E]"><AlertTriangle className="h-3 w-3" /><span className="hidden sm:inline">Acompanhar</span></span>}
                      </p>
                      <p className="truncate text-[11px] tabular-nums text-slate-500 dark:text-slate-400">{row.attendances} atendimentos · {row.qualifiedAttendances} qualificados<span className="md:hidden"> · {row.validSales} vendas · {row.conversionRate === null ? "—" : `${decimal(row.conversionRate)}%`}</span></p>
                    </div>
                    <p className="text-right text-sm font-bold tabular-nums text-slate-900 dark:text-white">{money(row.revenue)}<span className="block text-[10px] font-medium text-[#5f6b00] dark:text-[#C4D600]">prêmio{row.rewardMonthly ? " do mês" : ""} {money(row.reward)}</span></p>
                    <p className="hidden text-right text-sm font-semibold tabular-nums text-slate-800 md:block dark:text-slate-100">{row.validSales}</p>
                    <p className="hidden text-right text-sm font-semibold tabular-nums text-slate-800 md:block dark:text-slate-100">{row.conversionRate === null ? "—" : `${decimal(row.conversionRate)}%`}</p>
                    <div className="col-span-2 col-start-2 flex min-w-0 items-center gap-2 md:col-span-1 md:col-start-auto">
                      <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-white/5" role="progressbar" aria-label={`Meta de ${row.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}><div className={`h-full rounded-full ${GOAL_BAR[row.goalStatus]}`} style={{ width: `${percent}%` }} /></div>
                      <span className="w-14 shrink-0 text-right text-[11px] tabular-nums text-slate-500 dark:text-slate-400">{row.goalPercent === null ? "sem meta" : `${decimal(row.goalPercent, 0)}%`}</span>
                    </div>
                    <ChevronRight className="hidden h-4 w-4 text-slate-300 md:block dark:text-slate-600" />
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      ) : <EmptyState icon={Users} title="Sem atendentes" text="Os atendentes aparecem aqui assim que tiverem conversas no período." />}
    </section>
  );
}

const STAGE_ACCENT: Record<string, string> = {
  started: "border-t-slate-400",
  forwarded: "border-t-[#002187] dark:border-t-sky-400",
  won: "border-t-[#C4D600]",
  lost: "border-t-rose-400",
};

function AttendantPipeline({ columns, openingId, onOpen }: { columns: ReturnType<typeof buildAttendantPipeline>; openingId: string | null; onOpen: (id: string) => void }) {
  return (
    // Board em linha única (como /pipelines): rola na horizontal, nunca quebra colunas para baixo.
    <section className="flex min-w-0 flex-nowrap gap-3 overflow-x-auto overscroll-x-contain pb-3">
      {columns.map((column) => (
        <div key={column.id} className={`flex w-[82vw] max-w-[300px] shrink-0 flex-col rounded-2xl border border-t-4 border-slate-200 bg-slate-50/70 sm:w-[280px] dark:border-white/10 dark:bg-white/[0.03] ${STAGE_ACCENT[column.id]}`}>
          <header className="border-b border-slate-200/70 px-3 py-2.5 dark:border-white/5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="min-w-0 truncate text-sm font-bold text-[#051647] dark:text-white">{column.title}</h3>
              <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-xs font-bold tabular-nums text-slate-600 ring-1 ring-slate-200 dark:bg-white/10 dark:text-slate-200 dark:ring-white/10">{column.cards.length}</span>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">{column.id === "won" ? `${money(column.total)}${column.rewards > 0 ? ` · premiação ${money(column.rewards)}` : ""}` : column.hint}</p>
          </header>
          <div className="max-h-[60vh] min-h-24 space-y-2 overflow-y-auto overscroll-contain p-2">
            {column.cards.map((card) => (
              <button key={card.id} type="button" onClick={() => onOpen(card.id)} className="block w-full min-w-0 cursor-pointer rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm transition-shadow hover:shadow-md dark:border-white/10 dark:bg-[#07194f]">
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <p className="min-w-0 break-words text-sm font-semibold text-[#051647] dark:text-white">{card.customerName}</p>
                  {openingId === card.id ? <LoaderCircle className="h-4 w-4 shrink-0 animate-spin text-slate-400" /> : card.amount !== null && <span className="shrink-0 text-sm font-bold tabular-nums text-slate-900 dark:text-white">{money(card.amount)}</span>}
                </div>
                {card.summary && <p className="mt-1 line-clamp-2 break-words text-xs text-slate-600 dark:text-slate-300">{card.summary}</p>}
                <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                  {card.store && <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 dark:bg-white/5"><Store className="h-3 w-3" />Loja {card.store}</span>}
                  <span>{dateTime(card.attendanceAt)}</span>
                  {card.pending && <span className="rounded-full bg-slate-500/10 px-2 py-0.5 font-semibold text-slate-600 dark:text-slate-300">em validação</span>}
                  {card.reward !== null && card.reward > 0 && <span className="inline-flex items-center gap-1 font-semibold text-[#5f6b00] dark:text-[#C4D600]"><CircleDollarSign className="h-3 w-3" />{money(card.reward)}</span>}
                </div>
              </button>
            ))}
            {!column.cards.length && <p className="px-2 py-6 text-center text-xs text-slate-400">Nenhum cliente nesta etapa.</p>}
          </div>
        </div>
      ))}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Gráfico                                                             */
/* ------------------------------------------------------------------ */

function EvolutionChart({ data, isDark }: { data: Payload["evolution"]; isDark: boolean }) {
  const theme = chartTheme(isDark);
  const rows = data.map((point) => ({ ...point, label: shortDay(point.day) }));
  if (!rows.some((point) => point.attendances || point.sales)) return <EmptyState icon={Activity} title="Sem movimento no período" text="Atendimentos e vendas aparecem aqui dia a dia." />;
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
          <CartesianGrid vertical={false} stroke={theme.grid} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: theme.tick, fontSize: 11 }} minTickGap={12} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: theme.tick, fontSize: 11 }} width={44} />
          <Tooltip cursor={{ fill: theme.cursor }} content={<ChartTooltip />} />
          <Bar dataKey="attendances" name="Atendimentos" fill={isDark ? "#3b5bdb" : "#002187"} radius={[4, 4, 0, 0]} maxBarSize={22} />
          <Line type="monotone" dataKey="sales" name="Vendas convertidas" stroke="#C4D600" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Lista                                                               */
/* ------------------------------------------------------------------ */

function ItemRow({ item, tab, showAttendant, opening, onOpen, selection }: { item: Item; tab: Tab; showAttendant: boolean; opening: boolean; onOpen: () => void; selection?: { checked: boolean; onToggle: () => void } }) {
  const state = verdict(item);
  return (
    <li className={`flex min-w-0 items-start gap-1 ${selection?.checked ? "rounded-xl bg-[#002187]/[0.04] dark:bg-[#C4D600]/[0.06]" : ""}`}>
      {selection && (
        <label className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center self-center">
          <input type="checkbox" checked={selection.checked} onChange={selection.onToggle} aria-label={`Selecionar ${item.customerName}`} className="h-5 w-5 cursor-pointer rounded accent-[#002187] dark:accent-[#C4D600]" />
        </label>
      )}
      <button type="button" onClick={onOpen} className="flex w-full min-w-0 flex-1 cursor-pointer items-start gap-3 rounded-xl px-2 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.03]">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <p className="min-w-0 truncate font-semibold text-[#051647] dark:text-white">{item.customerName}</p>
            {item.category === "validating" && <span className="rounded-full bg-slate-500/10 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">em validação</span>}
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${VERDICT_CLASS[state.tone]}`}>{state.label}</span>
          </div>
          <p className="mt-0.5 break-words text-xs text-slate-500 dark:text-slate-400">
            {tab === "sales"
              ? <>Loja {item.store ?? "—"} · {item.seller ?? "vendedor não informado"} · nota {shortDay(item.saleDate)}</>
              : <>Atendido em {dateTime(item.attendanceAt)}{item.targetStore ? ` · indicado para ${item.targetStore}` : ""}</>}
            {showAttendant && <> · {item.attendantName}</>}
          </p>
          {(item.aiSummary || item.reviewNote) && <p className="mt-1 line-clamp-2 break-words text-xs text-slate-600 dark:text-slate-300">{item.reviewNote ? `Gestor: ${item.reviewNote}` : item.aiSummary}</p>}
        </div>
        {tab === "sales" && (
          <div className="shrink-0 text-right tabular-nums">
            <p className="font-semibold text-slate-900 dark:text-white">{money(item.netAmount)}</p>
            {item.reward !== null && <p className="mt-0.5 flex items-center justify-end gap-1 text-[11px] font-medium text-[#5f6b00] dark:text-[#C4D600]"><CircleDollarSign className="h-3 w-3" />{money(item.reward)}</p>}
          </div>
        )}
        {opening ? <LoaderCircle className="mt-1 h-4 w-4 shrink-0 animate-spin text-slate-400" /> : <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-slate-300 dark:text-slate-600" />}
      </button>
    </li>
  );
}

type DetailTab = "resumo" | "pedido" | "conversa";

function DetailTabs({ detail }: { detail: Detail }) {
  const [tab, setTab] = useState<DetailTab>("resumo");
  const tabs: { id: DetailTab; label: string; icon: React.ElementType; count?: number }[] = [
    { id: "resumo", label: "Resumo", icon: ClipboardList },
    { id: "pedido", label: "Pedido VMSet", icon: Receipt, count: detail.saleKey ? detail.orderLines.length : undefined },
    { id: "conversa", label: "Conversa", icon: MessagesSquare, count: detail.messages.length },
  ];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div role="tablist" aria-label="Seções do atendimento" className="grid shrink-0 grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-white/[0.03]">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button key={item.id} type="button" role="tab" id={`detail-tab-${item.id}`} aria-controls={`detail-panel-${item.id}`} aria-selected={active} onClick={() => setTab(item.id)} className={`flex min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-bold transition-colors ${active ? "bg-[#051647] text-white shadow-sm dark:bg-[#C4D600] dark:text-[#051647]" : "text-slate-600 hover:bg-white hover:text-[#051647] dark:text-slate-300 dark:hover:bg-white/5"}`}>
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{item.label}</span>
              {item.count !== undefined && <span className={`hidden rounded-full px-1.5 text-[10px] tabular-nums sm:inline ${active ? "bg-white/20" : "bg-slate-200 dark:bg-white/10"}`}>{item.count}</span>}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={`detail-panel-${tab}`} aria-labelledby={`detail-tab-${tab}`} className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5">
        {tab === "resumo" && <DetailSummary detail={detail} onOpen={setTab} />}
        {tab === "pedido" && <DetailOrder detail={detail} />}
        {tab === "conversa" && <DetailConversation detail={detail} />}
      </div>
    </div>
  );
}

function DetailField({ label, value, strong = false }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg bg-slate-50 px-3 py-2 dark:bg-white/5">
      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className={`mt-0.5 break-words text-sm tabular-nums ${strong ? "font-bold text-[#051647] dark:text-[#C4D600]" : "font-semibold text-slate-800 dark:text-slate-100"}`}>{value}</dd>
    </div>
  );
}

function DetailSummary({ detail, onOpen }: { detail: Detail; onOpen: (tab: DetailTab) => void }) {
  const state = verdict(detail);
  const phoneDisplay = usePhoneDisplay();
  return (
    <div className="space-y-4">
      <dl className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
        <DetailField label="Situação" value={<span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${VERDICT_CLASS[state.tone]}`}>{state.label}{detail.aiConfidence !== null ? ` · ${detail.aiConfidence}%` : ""}</span>} />
        <DetailField label="Telefone" value={phoneDisplay.show(detail.phone, formatPhoneIntl) || "—"} />
        <DetailField label="Atendido em" value={dateTime(detail.attendanceAt)} />
        <DetailField label={detail.saleKey ? "Valor da venda" : "Compra"} value={detail.saleKey ? money(detail.netAmount) : "Sem compra registrada"} strong={!!detail.saleKey} />
        {detail.saleKey && <DetailField label="Pedido" value={`${detail.orderNumber ? `#${detail.orderNumber}` : "—"}${detail.saleDate ? ` · nota ${shortDay(detail.saleDate)}` : ""}`} />}
        {detail.saleKey && <DetailField label="Vendedor" value={detail.seller ?? "não informado"} />}
        {detail.targetStore && <DetailField label="Loja indicada" value={detail.targetStore} />}
      </dl>
      {(detail.aiSummary || detail.reviewNote) ? (
        <div className="space-y-2 rounded-xl border border-[#C4D600]/40 bg-[#C4D600]/10 p-3 text-sm text-slate-700 dark:text-slate-200">
          {detail.aiSummary && <p className="break-words"><strong>Resumo da IA:</strong> {detail.aiSummary}</p>}
          {detail.reviewNote && <p className="break-words"><strong>Gestor:</strong> {detail.reviewNote}</p>}
        </div>
      ) : <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500 dark:bg-white/5 dark:text-slate-400">Sem resumo da IA para este atendimento.</p>}
      <div className="flex flex-wrap gap-2">
        {detail.saleKey && <button type="button" onClick={() => onOpen("pedido")} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-white/5"><Receipt className="h-3.5 w-3.5" />Ver pedido</button>}
        <button type="button" onClick={() => onOpen("conversa")} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-white/5"><MessagesSquare className="h-3.5 w-3.5" />Ver conversa</button>
      </div>
    </div>
  );
}

function DetailOrder({ detail }: { detail: Detail }) {
  if (!detail.saleKey) return <EmptyState icon={Receipt} title="Sem pedido no VMSet" text="Este atendimento ainda não tem compra registrada." />;
  return (
    <section className="space-y-3">
      <h3 className="break-words text-sm font-bold text-[#051647] dark:text-white">{orderHeadline(detail)}</h3>
      <div className="space-y-2">
            {detail.orderLines.map((line, index) => (
              <div key={`${line.productCode}-${index}`} className={`flex items-start justify-between gap-3 rounded-lg border p-2.5 ${line.type === "Devolucao Cliente" ? "border-rose-200 bg-rose-50/60 dark:border-rose-900 dark:bg-rose-950/20" : "border-slate-200 dark:border-slate-700"}`}>
                <div className="min-w-0">
                  <p className="break-words text-xs font-semibold text-[#051647] dark:text-white">{line.description ?? "Item sem descrição"}</p>
                  <p className="mt-0.5 text-[10px] text-slate-500">{line.brand ?? line.category ?? "VMSet"}{line.quantity !== null ? ` · qtd. ${line.quantity}` : ""}{line.type === "Devolucao Cliente" ? " · devolvido" : ""}</p>
                </div>
                <strong className="shrink-0 text-xs tabular-nums text-slate-700 dark:text-slate-200">{money(line.amount)}</strong>
              </div>
            ))}
            {!detail.orderLines.length && <p className="text-xs text-slate-500">Itens do pedido indisponíveis no espelho do VMSet.</p>}
      </div>
      <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-white/5">
        <span className="font-semibold text-slate-600 dark:text-slate-300">Total líquido</span>
        <strong className="tabular-nums text-[#051647] dark:text-[#C4D600]">{money(detail.netAmount)}</strong>
      </div>
    </section>
  );
}

function DetailConversation({ detail }: { detail: Detail }) {
  const phoneDisplay = usePhoneDisplay();
  return (
    <div>
      <section>
        <h3 className="mb-2 text-sm font-bold text-[#051647] dark:text-white">Conversa no WhatsApp · {phoneDisplay.show(detail.phone, formatPhoneIntl) || "sem telefone"}</h3>
        <div className="space-y-2 rounded-xl bg-slate-50/70 p-3 dark:bg-slate-950/30">
          {detail.messages.map((message) => (
            <article key={message.id} className={`max-w-[92%] rounded-xl border p-2.5 text-xs leading-relaxed ${message.attendant ? "ml-auto border-[#002187]/20 bg-[#002187]/[0.06] text-[#051647] dark:border-[#C4D600]/20 dark:bg-[#C4D600]/10 dark:text-slate-100" : "border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-[#07194f] dark:text-slate-200"}`}>
              <div className="mb-1 flex items-center justify-between gap-3 text-[10px] text-slate-400"><strong>{message.attendant ? message.authorName ?? "Atendente" : message.author === "customer" ? detail.customerName : "Automação"}</strong><time>{dateTime(message.createdAt)}</time></div>
              <p className="whitespace-pre-wrap break-words">{message.text || (message.transcription ? "Áudio" : "Anexo de mídia")}</p>
              {message.transcription && <p className="mt-1 border-l-2 border-[#C4D600] pl-2 text-slate-500">Áudio: {message.transcription}</p>}
            </article>
          ))}
          {!detail.messages.length && <p className="py-6 text-center text-xs text-slate-500">Sem mensagens nesta conversa.</p>}
        </div>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Diálogos do gestor                                                  */
/* ------------------------------------------------------------------ */

const inputClass = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-slate-900 dark:text-white";
const labelClass = "block space-y-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300";
const goalLabel = "block text-xs font-semibold text-slate-700 dark:text-slate-200";

/** Formulário da meta do atendente (usado em /vendas/metas › Atendentes). */
export function GoalDialog({ attendants, month, initialAttendant, initial, fallback, onClose, onSaved }: {
  attendants: { id: string; name: string }[];
  month: string;
  initialAttendant: string;
  initial: Payload["goalInput"];
  fallback: RewardRule;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [userId, setUserId] = useState(initialAttendant);
  const [sales, setSales] = useState(initial?.salesTarget ? String(initial.salesTarget) : "");
  const [revenue, setRevenue] = useState(initial?.revenueTarget ? String(initial.revenueTarget) : "");
  const [customReward, setCustomReward] = useState(!!initial?.reward);
  const [mode, setMode] = useState<RewardMode>(initial?.reward?.mode ?? fallback.mode);
  const [value, setValue] = useState(fieldNumber(initial?.reward?.value ?? fallback.value));
  const [step, setStep] = useState(fieldNumber(initial?.reward?.step ?? fallback.step));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const toast = useToast();
  const [touched, setTouched] = useState(false);
  const errors = goalFormErrors({ userId, sales, revenue, customReward, mode, value, step });
  const shown = touched ? errors : {};
  const attendantName = attendants.find((item) => item.id === userId)?.name ?? null;

  async function save() {
    setTouched(true);
    setError("");
    if (Object.keys(errors).length) return;
    setSaving(true);
    try {
      const response = await fetch("/api/atendentes/goals", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, month, salesTarget: goalNumber(sales), revenueTarget: goalNumber(revenue), rewardMode: customReward ? mode : null, rewardValue: customReward ? goalNumber(value) : null, rewardStep: customReward && mode === "block" ? goalNumber(step) : null }),
      });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Não foi possível salvar a meta.");
      toast.success("Meta salva", attendantName ? `${attendantName} · ${monthName(month)}` : undefined);
      onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar a meta.");
    } finally {
      setSaving(false);
    }
  }

  const field = (invalid: boolean) => `h-11 w-full min-w-0 rounded-lg border bg-white text-sm tabular-nums text-slate-900 outline-none transition-colors focus:ring-2 dark:bg-slate-900 dark:text-white ${invalid ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500/20" : "border-slate-200 focus:border-[#002187] focus:ring-[#002187]/15 dark:border-slate-700"}`;
  const fieldError = (key: keyof typeof shown) => shown[key] ? <p id={`goal-${key}-error`} className="mt-1 flex items-center gap-1 text-[11px] font-medium text-rose-600 dark:text-rose-300"><AlertTriangle className="h-3 w-3 shrink-0" />{shown[key]}</p> : null;

  return (
    <EntityDialog titleId="attendant-goal-title" title="Definir meta do atendente" description={`Meta individual de ${monthName(month)} · preencha vendas, faturamento ou os dois`} size="md" onClose={onClose}>
      <form noValidate onSubmit={(event) => { event.preventDefault(); void save(); }} className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain pb-1">
          <fieldset className="space-y-1.5">
            <label htmlFor="goal-user" className={goalLabel}>Atendente</label>
            <select id="goal-user" value={userId} onChange={(event) => setUserId(event.target.value)} aria-invalid={!!shown.userId} aria-describedby={shown.userId ? "goal-userId-error" : undefined} className={`${field(!!shown.userId)} cursor-pointer px-3`}>
              <option value="">Escolha o atendente</option>
              {attendants.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            {fieldError("userId")}
          </fieldset>

          <fieldset className="space-y-3 rounded-xl border border-slate-200 p-3 sm:p-4 dark:border-slate-700">
            <legend className="px-1 text-xs font-bold text-[#051647] dark:text-white">Metas do mês</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label htmlFor="goal-sales" className={goalLabel}>Vendas convertidas</label>
                <div className="relative mt-1.5">
                  <input id="goal-sales" inputMode="numeric" value={sales} onChange={(event) => setSales(event.target.value.replace(/[^\d]/g, ""))} placeholder="Ex.: 60" aria-invalid={!!shown.sales} aria-describedby={shown.sales ? "goal-sales-error" : "goal-sales-hint"} className={`${field(!!shown.sales)} pl-3 pr-16`} />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">vendas</span>
                </div>
                {fieldError("sales") ?? <p id="goal-sales-hint" className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Vendas validadas no VMSet.</p>}
              </div>
              <div className="min-w-0">
                <label htmlFor="goal-revenue" className={goalLabel}>Faturamento gerado</label>
                <div className="relative mt-1.5">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">R$</span>
                  <input id="goal-revenue" inputMode="decimal" value={revenue} onChange={(event) => setRevenue(event.target.value.replace(/[^\d.,]/g, ""))} placeholder="80.000,00" aria-invalid={!!shown.revenue} aria-describedby={shown.revenue ? "goal-revenue-error" : "goal-revenue-hint"} className={`${field(!!shown.revenue)} pl-10 pr-3`} />
                </div>
                {fieldError("revenue") ?? <p id="goal-revenue-hint" className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Soma líquida das vendas.</p>}
              </div>
            </div>
          </fieldset>

          <fieldset className="space-y-3 rounded-xl border border-slate-200 p-3 sm:p-4 dark:border-slate-700">
            <legend className="px-1 text-xs font-bold text-[#051647] dark:text-white">Premiação</legend>
            <div role="radiogroup" aria-label="Regra de premiação" className="grid gap-2 sm:grid-cols-2">
              {[
                { custom: false, title: "Regra geral", text: ruleLabel(fallback) },
                { custom: true, title: "Premiação própria", text: "Valor exclusivo deste atendente" },
              ].map((option) => {
                const active = customReward === option.custom;
                return (
                  <button key={option.title} type="button" role="radio" aria-checked={active} onClick={() => setCustomReward(option.custom)} className={`flex min-w-0 cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-left transition-colors ${active ? "border-[#002187] bg-[#002187]/5 ring-1 ring-[#002187]/25 dark:border-[#C4D600] dark:bg-[#C4D600]/10" : "border-slate-200 hover:border-slate-300 dark:border-slate-700"}`}>
                    <span className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border-2 ${active ? "border-[#002187] dark:border-[#C4D600]" : "border-slate-300 dark:border-slate-600"}`}>{active && <span className="h-2 w-2 rounded-full bg-[#002187] dark:bg-[#C4D600]" />}</span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">{option.title}</span>
                      <span className="block break-words text-[11px] text-slate-500 dark:text-slate-400">{option.text}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            {customReward && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className={`min-w-0 ${mode === "block" ? "sm:col-span-2" : ""}`}>
                  <label htmlFor="goal-mode" className={goalLabel}>Como calcular</label>
                  <select id="goal-mode" value={mode} onChange={(event) => setMode(event.target.value as RewardMode)} className={`${field(false)} mt-1.5 cursor-pointer px-3`}>
                    <option value="block">A cada R$ vendidos, ganha R$</option>
                    <option value="sale">Valor fixo por venda</option>
                    <option value="percentage">% do faturamento</option>
                  </select>
                </div>
                {mode === "block" && (
                  <div className="min-w-0">
                    <label htmlFor="goal-step" className={goalLabel}>A cada (vendido)</label>
                    <div className="relative mt-1.5">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">R$</span>
                      <input id="goal-step" inputMode="decimal" value={step} onChange={(event) => setStep(event.target.value.replace(/[^\d.,]/g, ""))} placeholder="10.000" aria-invalid={!!shown.step} aria-describedby={shown.step ? "goal-step-error" : undefined} className={`${field(!!shown.step)} pl-10 pr-3`} />
                    </div>
                    {fieldError("step")}
                  </div>
                )}
                <div className="min-w-0">
                  <label htmlFor="goal-reward" className={goalLabel}>{mode === "block" ? "Ganha" : mode === "sale" ? "Valor por venda" : "Percentual"}</label>
                  <div className="relative mt-1.5">
                    {mode !== "percentage" && <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">R$</span>}
                    <input id="goal-reward" inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value.replace(/[^\d.,]/g, ""))} aria-invalid={!!shown.reward} aria-describedby={shown.reward ? "goal-reward-error" : undefined} className={`${field(!!shown.reward)} ${mode !== "percentage" ? "pl-10 pr-3" : "pl-3 pr-8"}`} />
                    {mode === "percentage" && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">%</span>}
                  </div>
                  {fieldError("reward")}
                </div>
                {mode === "block" && <div className="min-w-0 sm:col-span-2"><BlockExample value={value} step={step} revenue={revenue} /></div>}
              </div>
            )}
          </fieldset>

          {error && <p role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{error}</p>}
        </div>

        <footer className="mt-4 flex shrink-0 flex-col-reverse gap-2 border-t border-slate-200 pt-3 sm:flex-row sm:justify-end dark:border-slate-700">
          <button type="button" onClick={onClose} disabled={saving} className="h-11 cursor-pointer rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60 sm:h-10 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/5">Cancelar</button>
          <button type="submit" disabled={saving} className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#051647] px-5 text-sm font-semibold text-white hover:bg-[#002187] disabled:cursor-not-allowed disabled:opacity-60 sm:h-10 dark:bg-[#C4D600] dark:text-[#051647]">
            {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{saving ? "Salvando..." : "Salvar meta"}
          </button>
        </footer>
      </form>
    </EntityDialog>
  );
}

function RulesDialog({ settings, onClose, onSaved }: { settings: Settings; onClose: () => void; onSaved: () => Promise<void> }) {
  const [windowDays, setWindowDays] = useState<7 | 15>(settings.attributionWindowDays);
  const [mode, setMode] = useState(settings.commissionMode);
  const [value, setValue] = useState(fieldNumber(settings.commissionValue));
  const [step, setStep] = useState(fieldNumber(settings.commissionStep));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    const parsed = goalNumber(value);
    const parsedStep = mode === "block" ? goalNumber(step) : null;
    const invalid = rewardError(mode, parsed, parsedStep);
    if (invalid) {
      setError(invalid.error);
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/atendentes/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ attributionWindowDays: windowDays, commissionMode: mode, commissionValue: parsed, commissionStep: parsedStep }) });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Não foi possível salvar as regras.");
      await onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar as regras.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <EntityDialog titleId="attendant-rules-title" title="Regras de atribuição e premiação" description="Valem para todos os atendentes sem premiação própria" size="md" onClose={onClose}>
      <div className="space-y-4">
        <label className={labelClass}>Janela de atribuição (atendimento → compra)
          <select value={windowDays} onChange={(event) => setWindowDays(Number(event.target.value) as 7 | 15)} className={`${inputClass} cursor-pointer`}><option value={7}>7 dias</option><option value={15}>15 dias</option></select>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={`${labelClass} ${mode === "block" ? "sm:col-span-2" : ""}`}>Premiação geral
            <select value={mode} onChange={(event) => setMode(event.target.value as RewardMode)} className={`${inputClass} cursor-pointer`}><option value="block">A cada R$ vendidos, ganha R$</option><option value="sale">R$ por venda validada</option><option value="percentage">% sobre o faturamento</option></select>
          </label>
          {mode === "block" && <label className={labelClass}>A cada quanto vendido (R$)<input inputMode="decimal" value={step} onChange={(event) => setStep(event.target.value.replace(/[^\d.,]/g, ""))} placeholder="10.000" className={inputClass} /></label>}
          <label className={labelClass}>{mode === "block" ? "Ganha (R$)" : mode === "sale" ? "Valor por venda (R$)" : "Percentual (%)"}<input inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value.replace(/[^\d.,]/g, ""))} className={inputClass} /></label>
        </div>
        {mode === "block" && <BlockExample value={value} step={step} />}
        <p className="text-xs text-slate-500 dark:text-slate-400">Ao salvar, as atribuições do período são recalculadas com a nova janela.</p>
        {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-10 cursor-pointer rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/5">Cancelar</button>
          <button type="button" onClick={() => void save()} disabled={saving} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#051647] px-4 text-sm font-semibold text-white hover:bg-[#002187] disabled:opacity-60 dark:bg-[#C4D600] dark:text-[#051647]">
            {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Salvar regras
          </button>
        </div>
      </div>
    </EntityDialog>
  );
}
