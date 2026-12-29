"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Bar, CartesianGrid, Cell, ComposedChart, Area, AreaChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  Activity, BadgeCheck, BadgeDollarSign, Bell, BellOff, CalendarDays, Check, ChevronLeft, ChevronRight, CreditCard, Expand, Eye, Glasses, Hash, LayoutList, Loader2, MessageCircle, Minimize, Package, Pencil,
  ChevronDown, FileSpreadsheet, Handshake, MapPin, Megaphone, Receipt, SlidersHorizontal, RefreshCw, Search, ShoppingBag, Store, Sun, Tags, Target, TrendingUp, Trophy, UserRound, Users, WifiOff, X, Zap, ArrowDownRight, ArrowUpRight, History,
} from "lucide-react";
import { clockOf, cutoffGap, formatPct, fullMonthLastYear, monthReachPct, ordersUntil, weekdayOf, yoyChange, yoyLabel, yoyPairsDetail, yoyRange } from "@/lib/sales-live/yoy";
import { goalTitle } from "@/lib/sales-goals/network";
import { EntityDialog } from "@/components/EntityDialog";
import { useToast } from "@/components/ToastProvider";
import { ChartTooltip, FadeGradient, FilterSelect, SegmentedControl, cardClass, chartTheme } from "@/components/dashboard/DashboardKit";
import { useCrmTheme } from "@/hooks/useCrmTheme";
import { StoreMultiSelect } from "@/components/sales-live/StoreMultiSelect";
import { ItemMultiSelect } from "@/components/sales-live/ItemMultiSelect";
import { ExportReportDialog, type ExportInitial } from "@/components/sales-live/ExportReportDialog";
import { YearView, useYearSales } from "@/components/sales-live/YearView";
import { SourceCards } from "@/components/sales-live/SourceCards";
import { yearStores } from "@/lib/sales-live/year";
import { EMPTY_ITEM_FILTER, filterOrdersByItems, filterReturnsByItems, hasItemFilter, itemFilterOptions, itemTotals, type ItemFilter } from "@/lib/sales-live/item-filter";
import { ordersInStores, placeLabel, placeOptions, scopeStores, searchOrders, storeInPlace, storeSelectionLabel } from "@/lib/sales-live/filters";
import { LeaderboardCard } from "@/components/sales-live/LeaderboardCard";
import { sellerKey, sellerLeaders, storeLeaders } from "@/lib/sales-live/leaderboard";
import {
  KIND_LABEL, MAX_PERIOD_DAYS, crmShare, dailySeries, dayKpis, dayOfInstant, formatMoney, hourlySeries, isNewSale, mergeOrders, mixByKind, mixByPayment, ordersOfSource, paginate, periodRange, returnRate, returnsByStore, saleWhen, validPeriod,
  type CategoryKind, type HourPoint, type LiveEvent, type LiveOrder, type LiveSnapshot, type PeriodPreset, type SaleSource, type SalesGoal, type StoreReturn,
} from "@/lib/sales-live/feed";

type Status = "connecting" | "live" | "polling" | "offline" | "period";
type MobileTab = "feed" | "rank" | "chart";
/** WhatsApp e Campanhas filtram a tela inteira; Top lojas, só o feed. */
type Origin = "all" | SaleSource | "top";
const SOURCE_LABEL: Record<SaleSource, string> = { crm: "WhatsApp", campaign: "Campanhas" };
/** Rede própria (banco do VMSet, canal ao vivo), Franquias (banco das franquias) ou Ecommerce; as duas últimas por consulta a cada 15 s em "Hoje". */
type Network = "propria" | "franquias" | "ecommerce";
const NETWORK_TABS: { value: Network; label: string; icon: React.ElementType }[] = [
  { value: "propria", label: "Rede própria", icon: Store },
  { value: "franquias", label: "Franquias", icon: Handshake },
  { value: "ecommerce", label: "Ecommerce", icon: ShoppingBag },
];
/** Parâmetro da API para cada aba (Rede própria usa o padrão). */
const NETWORK_PARAM: Record<Network, string> = { propria: "", franquias: "&network=franquias", ecommerce: "&network=ecommerce" };
const NETWORK_PREFIX: Record<Network, string> = { propria: "", franquias: "franquias · ", ecommerce: "loja online · " };

const FLASH_MS = 2_500;
const POLL_MS = 15_000;
const SOUND_KEY = "crm_vendas_ao_vivo_alerta";
const GOAL_KEY = "crm_vendas_ao_vivo_meta";
/** Meta do card de faturamento: origem (Meta Geral ou soma das lojas) e período vêm da API. */
type LiveGoal = SalesGoal & { source?: "global" | "stores"; label?: string };
/** Ponto do gráfico de ritmo + o dia pareado do ano passado (valor e "Seg, 24/11/2025" no tooltip). */
type ChartPoint = HourPoint & { day?: string; lastYear?: number; lastYearLabel?: string };
const LIME = "#C4D600";
const PAGE_SIZE = 30;
const PERIOD_REFRESH_MS = 60_000;
const PERIOD_OPTIONS: { value: PeriodPreset | "year"; label: string; title: string }[] = [
  { value: "today", label: "Hoje (ao vivo)", title: "Vendas de hoje em tempo real" },
  { value: "week", label: "Esta semana", title: "De segunda-feira até hoje" },
  { value: "month", label: "Este mês", title: "Do dia 1º até hoje" },
  { value: "year", label: "Este ano", title: "De 1º de janeiro até hoje, mês a mês, com o ano passado" },
  { value: "custom", label: "Personalizado", title: "Escolha início e fim (até 93 dias)" },
];
/** "do dia", "da semana", "do mês", "do período" (títulos dos cards). */
const PERIOD_SUFFIX: Record<PeriodPreset, string> = { today: "do dia", week: "da semana", month: "do mês", custom: "do período" };
const shortDate = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

const KIND_ICON: Record<CategoryKind, React.ElementType> = { sol: Sun, grau: Glasses, lentes: Eye, outros: Package };
const KIND_COLOR: Record<CategoryKind, string> = { sol: "#F7915E", grau: "#002187", lentes: "#0ea5e9", outros: "#94a3b8" };
const PAYMENT_COLORS = ["#002187", LIME, "#F7915E", "#0ea5e9", "#8b5cf6", "#94a3b8", "#64748b"];

const compactMoney = (value: number) => (value >= 1000 ? `R$ ${(value / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : formatMoney(value));

/** Comparativo com o mesmo período do ano passado, dentro do card de faturamento (fundo azul-escuro). */
function YoyCompare({ current, previous, fullDay, period, label, pairs, error }: { current: number; previous: number | null; fullDay: number | null; period: PeriodPreset; label: string; pairs: string; error: string }) {
  const change = previous === null ? null : yoyChange(current, previous);
  const up = change?.direction === "up";
  const down = change?.direction === "down";
  const Arrow = down ? ArrowDownRight : ArrowUpRight;
  // Recorte "até HH:MM": quanto o ano passado ainda vendeu depois desse horário (só quando a diferença é relevante).
  const gap = previous !== null && fullDay !== null ? cutoffGap(previous, fullDay) : 0;
  const fullLabel = period === "today" ? "Dia inteiro" : "Período inteiro";
  const detail = gap ? `${fullLabel} no ano passado: ${formatMoney(fullDay!)} (+${formatMoney(gap)} depois deste horário)` : "";
  return (
    <div className="mt-2 flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-2xl bg-white/[0.07] px-3 py-2 ring-1 ring-white/10" title={[label, detail, `Dias comparados:\n${pairs}`].filter(Boolean).join("\n")}>
      <div className="min-w-0">
        <p className="flex min-w-0 items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-white/60"><History className="h-3.5 w-3.5 shrink-0" /><span className="truncate">Ano passado · {label}</span></p>
        <p className="mt-0.5 truncate text-sm font-bold tabular-nums text-white">
          {previous === null ? (error ? <span className="text-xs font-medium text-white/60">{error}</span> : <Loader2 className="inline h-3.5 w-3.5 animate-spin text-white/60" aria-label="Carregando comparativo" />) : formatMoney(previous)}
        </p>
        {gap > 0 && <p className="truncate text-[10px] text-white/55">{fullLabel}: {formatMoney(fullDay!)}</p>}
      </div>
      {change && (
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-sm font-bold tabular-nums ${up ? "bg-emerald-400/15 text-emerald-300" : down ? "bg-red-400/15 text-red-300" : "bg-white/10 text-white/70"}`}
          aria-label={change.pct === null ? (change.direction === "new" ? "Sem vendas no ano passado" : "Sem variação") : `${formatPct(change.pct)} em relação ao ano passado`}
        >
          {change.pct === null ? (change.direction === "new" ? "Novo" : "—") : <><Arrow className="h-4 w-4" />{formatPct(change.pct)}</>}
        </span>
      )}
    </div>
  );
}
const percent = (value: number) => `${value.toLocaleString("pt-BR", { maximumFractionDigits: value < 10 ? 1 : 0 })}%`;
const brHour = (now: Date) => Number(new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", hour12: false, timeZone: "America/Sao_Paulo" }).format(now)) % 24;

/** Número que sobe suavemente até o novo valor (faturamento a cada venda). */
function useAnimatedNumber(target: number) {
  const [value, setValue] = useState(target);
  const fromRef = useRef(target);
  useEffect(() => {
    const from = fromRef.current;
    if (from === target) return;
    const started = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const progress = Math.min(1, (now - started) / 900);
      const eased = 1 - (1 - progress) ** 3;
      const next = from + (target - from) * eased;
      setValue(next);
      fromRef.current = next;
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return value;
}

/** Bipe curto e vibração discreta (só se o alerta estiver ligado). */
function notifySale() {
  try {
    const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const context = new AudioCtx();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.15, context.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.25);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.26);
      oscillator.onended = () => void context.close();
    }
  } catch {
    // Navegador sem áudio: segue só com a vibração.
  }
  navigator.vibrate?.(80);
}

function LivePulse({ className = "bg-emerald-500" }: { className?: string }) {
  return <span className="relative flex h-2 w-2 shrink-0"><span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${className}`} /><span className={`relative inline-flex h-2 w-2 rounded-full ${className}`} /></span>;
}

function StatusPill({ status, updatedAt, now }: { status: Status; updatedAt: string | null; now: Date }) {
  const seconds = updatedAt ? Math.max(0, Math.round((now.getTime() - new Date(updatedAt).getTime()) / 1000)) : null;
  const ago = seconds === null ? "" : seconds < 20 ? "agora" : seconds < 60 ? `há ${seconds} seg` : `há ${Math.floor(seconds / 60)} min`;
  if (status === "period") return <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300"><CalendarDays className="h-3.5 w-3.5" />Histórico{ago ? ` · atualizado ${ago}` : ""}</span>;
  if (status === "offline") return <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:bg-red-500/15 dark:text-red-300"><WifiOff className="h-3.5 w-3.5" />Sem conexão{ago ? ` · ${ago}` : ""}</span>;
  if (status === "connecting") return <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300"><span className="h-2 w-2 animate-pulse rounded-full bg-slate-400" />Conectando...</span>;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C4D600]/25 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-[#051647] dark:text-[#C4D600]">
      <LivePulse />
      {status === "polling" ? "Ao vivo · econômico" : "Ao vivo"}
      {ago && <span className="font-medium normal-case tracking-normal opacity-70">· {ago}</span>}
    </span>
  );
}

/** Barra de progresso do card de faturamento (meta e mês cheio do ano passado usam a mesma). */
function ProgressTrack({ pct, label }: { pct: number; label?: string }) {
  return (
    <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/10" role={label ? "progressbar" : undefined} aria-label={label} aria-valuemin={label ? 0 : undefined} aria-valuemax={label ? 100 : undefined} aria-valuenow={label ? Math.round(pct) : undefined}>
      <div className="h-full rounded-full bg-gradient-to-r from-[#C4D600] to-[#e2f25c] shadow-[0_0_12px_rgba(196,214,0,0.6)] transition-[width] duration-700" style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  );
}

/** Linha "2025: 1.234 ↗ +5,0%" dos cards de Pedidos e Ticket médio. */
function LastYearLine({ label, current, previous, format, title }: { label: string; current: number; previous: number; format: (value: number) => string; title: string }) {
  const change = yoyChange(current, previous);
  const down = change.direction === "down";
  const Arrow = down ? ArrowDownRight : ArrowUpRight;
  return (
    <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 text-[11px] tabular-nums text-white/70" title={title}>
      <span className="min-w-0 truncate">{label}: {previous > 0 ? format(previous) : "—"}</span>
      {change.pct !== null && (
        <span className={`inline-flex shrink-0 items-center gap-0.5 font-bold ${down ? "text-red-300" : "text-emerald-300"}`}><Arrow className="h-3 w-3" />{formatPct(change.pct)}</span>
      )}
    </p>
  );
}

/** "Este mês": faturamento do mês cheio do ano passado e quanto dele já foi feito (mesmos filtros de loja e itens). */
function LastYearMonthBar({ revenue, fullMonth, month, error }: { revenue: number; fullMonth: number | null; month: { from: string; to: string }; error: string }) {
  const pct = fullMonth === null ? null : monthReachPct(revenue, fullMonth);
  // Crescimento ou queda sobre o valor FECHADO do mês (o card acima compara só os mesmos dias).
  const change = fullMonth === null ? null : yoyChange(revenue, fullMonth);
  const down = change?.direction === "down";
  const Arrow = down ? ArrowDownRight : ArrowUpRight;
  const short = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
  const label = `Mês cheio ${month.from.slice(5, 7)}/${month.from.slice(0, 4)}`;
  return (
    <div className="mt-3" title={`${label}: ${short(month.from)} a ${short(month.to)}/${month.from.slice(0, 4)} (faturamento líquido do VMSet)`}>
      <div className="flex items-center justify-between gap-2 text-[11px] text-white/70">
        <span className="flex min-w-0 items-center gap-1 font-semibold uppercase tracking-wide"><CalendarDays className="h-3.5 w-3.5 shrink-0 text-[#C4D600]" /><span className="truncate">{label}</span></span>
        <span className="flex shrink-0 items-center gap-1.5 py-0.5 font-semibold tabular-nums text-white">
          {fullMonth !== null ? formatMoney(fullMonth) : error ? <span className="font-medium text-white/60">{error}</span> : <Loader2 className="inline h-3.5 w-3.5 animate-spin text-white/60" aria-label="Carregando mês do ano passado" />}
          {change && change.pct !== null && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-sm font-bold ${down ? "bg-red-400/15 text-red-300" : "bg-emerald-400/15 text-emerald-300"}`}
              title="Faturamento deste mês até agora em relação ao mês inteiro fechado do ano passado"
              aria-label={`${formatPct(change.pct)} em relação ao mês fechado do ano passado`}
            >
              <Arrow className="h-4 w-4" />{formatPct(change.pct)}
            </span>
          )}
        </span>
      </div>
      <ProgressTrack pct={pct ?? 0} label={`${label} atingido`} />
      {fullMonth !== null && (
        <p className="mt-1.5 flex justify-between gap-2 text-[11px] tabular-nums text-white/70">
          <span className="font-bold text-[#C4D600]">{pct === null ? "—" : `${percent(pct)} atingido`}</span>
          <span className="truncate">{pct === null ? "sem vendas no ano passado" : revenue >= fullMonth ? "Mês do ano passado superado!" : `faltam ${formatMoney(fullMonth - revenue)}`}</span>
        </p>
      )}
    </div>
  );
}

/** Meta diária global (a mesma para todos, gravada no banco); só gestores veem o lápis. */
function GoalBar({ revenue, goal, canEdit, updatedBy, onChange, title, note }: { revenue: number; goal: number | null; canEdit: boolean; updatedBy?: string | null; onChange: (value: number | null) => void; title: string; note?: string | null }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const pct = goal ? Math.min(100, (revenue / goal) * 100) : 0;
  const save = () => {
    const parsed = Number(draft.replace(/[^\d,]/g, "").replace(",", "."));
    onChange(Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null);
    setEditing(false);
  };
  return (
    <div className="mt-4">
      <div className="flex items-center justify-between gap-2 text-[11px] text-white/70">
        <span className="flex min-w-0 items-center gap-1 font-semibold uppercase tracking-wide" title={note ?? undefined}><Target className="h-3.5 w-3.5 shrink-0 text-[#C4D600]" /><span className="truncate">{title}</span></span>
        {editing ? (
          <form onSubmit={(event) => { event.preventDefault(); save(); }} className="flex items-center gap-1">
            <input autoFocus inputMode="numeric" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Ex.: 80000" aria-label="Valor da meta diária" className="h-7 w-28 rounded-lg border border-white/20 bg-white/10 px-2 text-right text-xs font-semibold tabular-nums text-white outline-none placeholder:text-white/40 focus:border-[#C4D600]" />
            <button type="submit" aria-label="Salvar meta" className="grid h-7 w-7 cursor-pointer place-items-center rounded-lg bg-[#C4D600] text-[#051647]"><Check className="h-4 w-4" /></button>
            <button type="button" onClick={() => setEditing(false)} aria-label="Cancelar" className="grid h-7 w-7 cursor-pointer place-items-center rounded-lg bg-white/10 text-white"><X className="h-4 w-4" /></button>
          </form>
        ) : canEdit ? (
          <button type="button" onClick={() => { setDraft(goal ? String(goal) : ""); setEditing(true); }} title={`Editar a Meta Geral da rede (sincroniza com /vendas/metas)${updatedBy ? ` · definida por ${updatedBy}` : ""}`} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-0.5 font-semibold tabular-nums text-white hover:bg-white/10">
            {goal ? formatMoney(goal) : "Definir meta"}<Pencil className="h-3.5 w-3.5 text-white/60" />
          </button>
        ) : (
          <span title={updatedBy ? `Definida por ${updatedBy}` : undefined} className="px-1.5 py-0.5 font-semibold tabular-nums text-white">{goal ? formatMoney(goal) : "Sem meta definida"}</span>
        )}
      </div>
      <ProgressTrack pct={pct} />
      {goal ? (
        <p className="mt-1.5 flex justify-between text-[11px] tabular-nums text-white/70">
          <span className="font-bold text-[#C4D600]">{percent((revenue / goal) * 100)}</span>
          <span>{revenue >= goal ? "Meta batida!" : `faltam ${formatMoney(goal - revenue)}`}</span>
        </p>
      ) : null}
    </div>
  );
}

function HeroSpark({ data }: { data: HourPoint[] }) {
  return (
    <div className="h-12 md:hidden" aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="hero-spark" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={LIME} stopOpacity={0.45} />
              <stop offset="100%" stopColor={LIME} stopOpacity={0} />
            </linearGradient>
          </defs>
          <YAxis hide domain={[0, "dataMax"]} />
          <Area type="monotone" dataKey="cumulative" stroke={LIME} strokeWidth={2} fill="url(#hero-spark)" dot={false} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

const HourlyChart = memo(function HourlyChart({ data, currentHour, isDark }: { data: ChartPoint[]; currentHour: number; isDark: boolean }) {
  const withLastYear = data.some((point) => point.lastYearLabel);
  const theme = chartTheme(isDark);
  const bar = isDark ? "#3b5bdb" : "#002187";
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 8, right: 0, left: -6, bottom: 0 }}>
        <defs>
          <FadeGradient id="hour-bar" color={bar} from={0.9} to={0.35} />
          <FadeGradient id="hour-now" color={LIME} from={1} to={0.55} />
        </defs>
        <CartesianGrid stroke={theme.grid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: theme.tick, fontSize: 11 }} dy={6} interval="preserveStartEnd" />
        <YAxis yAxisId="money" axisLine={false} tickLine={false} tick={{ fill: theme.tick, fontSize: 11 }} width={58} tickFormatter={(value: number) => (value >= 1000 ? `${(value / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} mil` : String(value))} />
        <YAxis yAxisId="orders" orientation="right" allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: theme.tick, fontSize: 11 }} width={28} />
        <Tooltip
          content={<ChartTooltip format={(item) => {
            if (item.dataKey === "lastYear") return `${formatMoney(Number(item.value ?? 0))} · ${(item as { payload?: ChartPoint }).payload?.lastYearLabel ?? ""}`;
            return item.dataKey === "revenue" ? formatMoney(Number(item.value ?? 0)) : `${item.value} pedidos`;
          }} />}
          cursor={{ fill: theme.cursor, radius: 8 }}
        />
        <Bar yAxisId="money" dataKey="revenue" name="Faturamento" radius={[8, 8, 0, 0]} maxBarSize={34} animationDuration={500}>
          {data.map((point) => <Cell key={point.hour} fill={point.hour === currentHour ? "url(#hour-now)" : "url(#hour-bar)"} />)}
        </Bar>
        {withLastYear && <Line yAxisId="money" type="monotone" dataKey="lastYear" name="Ano passado" stroke={isDark ? "#94a3b8" : "#64748b"} strokeWidth={2} strokeDasharray="5 4" dot={false} activeDot={{ r: 3 }} animationDuration={600} />}
        <Line yAxisId="orders" type="monotone" dataKey="orders" name="Pedidos" stroke="#F7915E" strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: isDark ? "#071440" : "#fff" }} animationDuration={600} />
      </ComposedChart>
    </ResponsiveContainer>
  );
});

function KindTag({ kind }: { kind: CategoryKind }) {
  const Icon = KIND_ICON[kind];
  return <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold" style={{ backgroundColor: `${KIND_COLOR[kind]}1f`, color: kind === "grau" ? undefined : KIND_COLOR[kind] }}><Icon className={`h-3 w-3 ${kind === "grau" ? "text-[#002187] dark:text-[#8fa6ff]" : ""}`} /><span className={kind === "grau" ? "text-[#002187] dark:text-[#8fa6ff]" : ""}>{KIND_LABEL[kind]}</span></span>;
}

/** Campanha que levou à compra: nome longo é cortado com reticências (o nome inteiro fica no title). */
function CampaignTag({ name }: { name: string }) {
  return <span title={`Campanha: ${name}`} className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md bg-[#F7915E]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#b4521f] dark:bg-[#F7915E]/20 dark:text-[#F7915E]"><Megaphone className="h-3 w-3 shrink-0" /><span className="truncate">{name}</span></span>;
}

function SaleCard({ order, now, today, arrivedAt, onOpen }: { order: LiveOrder; now: Date; today: string; arrivedAt?: number; onOpen: () => void }) {
  const isNew = isNewSale(order, now, arrivedAt);
  const flash = arrivedAt !== undefined && now.getTime() - arrivedAt < FLASH_MS;
  return (
    <li className={`min-w-0 ${flash ? "sale-flash rounded-2xl" : ""}`}>
      <button type="button" onClick={onOpen} className={`group relative flex w-full min-w-0 cursor-pointer items-stretch gap-3 rounded-2xl border bg-white p-3.5 text-left shadow-sm transition-all duration-500 hover:-translate-y-0.5 hover:shadow-md active:scale-[0.99] dark:bg-white/[0.03] ${isNew ? "border-[#C4D600] ring-2 ring-[#C4D600]/40" : "border-slate-200/80 hover:border-slate-300 dark:border-white/[0.07]"}`}>
        <span className={`w-1 shrink-0 rounded-full ${order.fromCrm ? "bg-[#C4D600]" : "bg-[#002187]/20 dark:bg-white/10"}`} aria-hidden />
        <span className="min-w-0 flex-1">
          {/* Valor nunca encolhe: com data longa ("03/11 · 11:44 · nota hoje 17:40") a hora desce de linha em vez de sobrepor. */}
          <span className="flex flex-wrap items-start justify-between gap-x-2 gap-y-0.5">
            <span className="flex shrink-0 flex-wrap items-center gap-2">
              <span className="whitespace-nowrap text-xl font-bold tabular-nums tracking-tight text-[#051647] dark:text-white">{formatMoney(order.amount)}</span>
              {isNew && <span className="inline-flex items-center gap-1 rounded-full bg-[#C4D600] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-[#051647] shadow animate-pulse"><Zap className="h-3 w-3" />Nova venda</span>}
            </span>
            <span className="shrink-0 pt-1 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">{saleWhen(order, now, today)}</span>
          </span>
          <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
            <span className="flex min-w-0 items-center gap-1 font-semibold text-[#002187] dark:text-[#C4D600]"><Store className="h-3.5 w-3.5 shrink-0" /><span className="min-w-0 break-words">{order.storeLabel}</span></span>
            {order.seller && <span className="flex min-w-0 items-center gap-1 text-slate-500 dark:text-slate-400"><UserRound className="h-3.5 w-3.5 shrink-0" /><span className="break-words">{order.seller}</span></span>}
          </span>
          <span className="mt-1 block min-w-0 break-words text-sm text-slate-700 dark:text-slate-200">{order.summary}<span className="text-slate-400"> · {order.items} {order.items === 1 ? "item" : "itens"}</span></span>
          <span className="mt-2 flex flex-wrap items-center gap-1.5">
            {(order.kinds ?? []).map((kind) => <KindTag key={kind} kind={kind} />)}
            {order.payment && <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-white/10 dark:text-slate-300">{order.payment}</span>}
            {order.fromCrm && <span className="inline-flex items-center gap-1 rounded-md bg-[#C4D600]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#051647] dark:text-[#C4D600]"><MessageCircle className="h-3 w-3" />Via WhatsApp / CRM</span>}
            {order.campaign && <CampaignTag name={order.campaign} />}
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 self-center text-slate-300 transition-transform group-hover:translate-x-0.5 dark:text-slate-600" />
      </button>
    </li>
  );
}

function OrderDrawer({ order, now, today, onClose }: { order: LiveOrder; now: Date; today: string; onClose: () => void }) {
  return (
    <EntityDialog
      titleId="venda-detalhe"
      title={`Pedido ${order.order}`}
      description={order.storeLabel}
      onClose={onClose}
      size="sheet"
      header={
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"><Hash className="h-3.5 w-3.5" />Pedido {order.order} · {saleWhen(order, now, today)}</p>
          <p className="mt-1 whitespace-nowrap text-2xl font-bold tabular-nums tracking-tight text-[#051647] sm:text-3xl dark:text-white">{formatMoney(order.amount)}</p>
          <p className="mt-0.5 flex min-w-0 items-center gap-1 text-sm font-semibold text-[#002187] dark:text-[#C4D600]"><Store className="h-4 w-4 shrink-0" /><span className="break-words">{order.storeLabel}</span></p>
          {order.campaign && <p className="mt-1.5 flex min-w-0"><CampaignTag name={order.campaign} /></p>}
        </div>
      }
    >
      <div className="space-y-4">
        <dl className="grid grid-cols-2 gap-2 text-xs">
          {[
            { icon: UserRound, label: "Vendedor", value: order.seller ?? "Não informado" },
            { icon: CreditCard, label: "Pagamento", value: order.payment ?? "Não informado" },
            { icon: Users, label: "Cliente", value: order.customer ?? "Não informado" },
            { icon: ShoppingBag, label: "Itens", value: `${order.items} ${order.items === 1 ? "item" : "itens"}` },
          ].map(({ icon: Icon, label, value }) => (
            <div key={label} className="min-w-0 rounded-xl bg-slate-50 p-2.5 dark:bg-white/[0.04]">
              <dt className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400"><Icon className="h-3 w-3" />{label}</dt>
              <dd className="mt-0.5 break-words font-semibold text-slate-800 dark:text-slate-100">{value}</dd>
            </div>
          ))}
        </dl>
        <section>
          <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Produtos do pedido</h3>
          {order.lines?.length ? (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 dark:divide-white/5 dark:border-white/[0.07]">
              {order.lines.map((line, index) => (
                <li key={index} className="flex min-w-0 items-start justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold text-slate-800 dark:text-slate-100">{line.label}{line.quantity > 1 && <span className="font-normal text-slate-400"> · {line.quantity}x</span>}</p>
                    {line.description && <p className="break-words text-xs text-slate-500 dark:text-slate-400">{line.description}</p>}
                    <div className="mt-1"><KindTag kind={line.kind} /></div>
                  </div>
                  <p className="shrink-0 text-sm font-bold tabular-nums text-[#051647] dark:text-white">{formatMoney(line.amount)}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-xl border border-dashed border-slate-200 p-3 text-sm text-slate-500 dark:border-white/10">{order.summary}</p>
          )}
        </section>
        {order.fromCrm ? (
          order.conversationId ? (
            <Link href={`/chat?c=${order.conversationId}`} className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#051647] px-4 py-3 text-sm font-semibold text-white shadow hover:bg-[#002187] dark:bg-[#C4D600] dark:text-[#051647]">
              <MessageCircle className="h-4 w-4" />Abrir conversa do cliente no chat
            </Link>
          ) : (
            <p className="flex items-center gap-2 rounded-xl bg-[#C4D600]/15 p-3 text-xs font-semibold text-[#051647] dark:text-[#C4D600]"><MessageCircle className="h-4 w-4 shrink-0" /><span className="min-w-0 break-words">{order.campaign ? `Cliente recebeu a campanha ${order.campaign} pelo WhatsApp do CRM.` : "Cliente atendido pelo CRM / WhatsApp nos 30 dias até a compra."}</span></p>
          )
        ) : null}
      </div>
    </EntityDialog>
  );
}

function SectionTitle({ icon: Icon, title, hint, children }: { icon: React.ElementType; title: string; hint?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400"><Icon className="h-4 w-4 text-[#002187]" />{title}</h2>
        {hint && <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

function MixBars({ slices, colorOf }: { slices: { key: string; label: string; amount: number; orders: number }[]; colorOf: (key: string, index: number) => string }) {
  const total = slices.reduce((sum, slice) => sum + slice.amount, 0) || 1;
  return (
    <div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/5">
        {slices.map((slice, index) => <span key={slice.key} className="h-full transition-[width] duration-700" style={{ width: `${(slice.amount / total) * 100}%`, backgroundColor: colorOf(slice.key, index) }} />)}
      </div>
      <ul className="mt-2.5 flex flex-wrap gap-1.5">
        {slices.map((slice, index) => (
          <li key={slice.key} className="inline-flex min-w-0 items-center gap-1.5 rounded-lg bg-slate-50 px-2 py-1 text-[11px] dark:bg-white/[0.04]">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: colorOf(slice.key, index) }} />
            <span className="font-medium text-slate-700 dark:text-slate-200">{slice.label}</span>
            <span className="font-bold tabular-nums text-[#051647] dark:text-white">{percent((slice.amount / total) * 100)}</span>
            <span className="tabular-nums text-slate-400">{compactMoney(slice.amount)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** /vendas/ao-vivo: WAR MAP (vendas faturadas no VMSet entrando em tempo real). */
export default function LiveSalesPage() {
  const { isDark } = useCrmTheme();
  const [orders, setOrders] = useState<LiveOrder[]>([]);
  // Devoluções de cliente do período: abatem o faturamento (líquido, como no relatório do VMSET).
  const [returns, setReturns] = useState<StoreReturn[]>([]);
  const [stores, setStores] = useState<LiveSnapshot["stores"]>([]);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("connecting");
  const [error, setError] = useState("");
  const [selectedStores, setSelectedStores] = useState<string[]>([]);
  // Estado/Região ("uf:GO", "reg:Norte"; "" = todos): recorta as lojas pela UF do cadastro.
  const [place, setPlace] = useState("");
  // Vendedor escolhido no ranking (loja|nome): filtra o feed; clicar de novo limpa.
  const [seller, setSeller] = useState<string | null>(null);
  const [itemFilter, setItemFilter] = useState<ItemFilter>(EMPTY_ITEM_FILTER);
  const [origin, setOrigin] = useState<Origin>("all");
  // Busca global: o campo responde na hora, o filtro do feed espera 200 ms depois da última tecla.
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<MobileTab>("feed");
  const [sound, setSound] = useState(false);
  // Meta do Dia global (banco): a mesma para todos; chega ao vivo pelo canal (evento "goal") quando alguém altera.
  // Meta do período exibido: Meta Geral de /vendas/metas na visão da rede; soma das lojas com lojas filtradas.
  const [goal, setGoal] = useState<number | null>(null);
  const [goalInfo, setGoalInfo] = useState<{ canEdit: boolean; updatedBy: string | null; source: LiveGoal["source"] | null; label: string | null }>({ canEdit: false, updatedBy: null, source: null, label: null });
  const goalQueryRef = useRef<{ preset: PeriodPreset; from: string; to: string; stores: string } | null>({ preset: "today", from: "", to: "", stores: "" });
  const applyGoal = useCallback((value: LiveGoal | null) => {
    setGoal(value?.amount ?? null);
    setGoalInfo((current) => ({ ...current, updatedBy: value?.updatedBy ?? null, source: value?.source ?? null, label: value?.label ?? null }));
  }, []);
  const putGoal = useCallback(async (amount: number | null) => {
    const query = goalQueryRef.current;
    const response = await fetch("/api/vendas/ao-vivo/meta", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount, preset: query?.preset, from: query?.from, to: query?.to }) });
    const body = (await response.json().catch(() => ({}))) as { data?: { goal: LiveGoal | null }; error?: string };
    if (!response.ok || !body.data) throw new Error(body.error ?? "Não foi possível salvar a meta.");
    return body.data.goal;
  }, []);
  const loadGoal = useCallback(async (first = false) => {
    const query = goalQueryRef.current;
    if (!query) return;
    const params = new URLSearchParams({ preset: query.preset, from: query.from, to: query.to, stores: query.stores });
    const response = await fetch(`/api/vendas/ao-vivo/meta?${params}`, { cache: "no-store" }).catch(() => null);
    if (!response?.ok) return;
    const { data } = (await response.json()) as { data: { goal: LiveGoal | null; canEdit: boolean } };
    // Resposta de um período/filtro que já mudou: descarta (a consulta nova está a caminho).
    if (goalQueryRef.current !== query) return;
    setGoalInfo((current) => ({ ...current, canEdit: data.canEdit }));
    let current = data.goal;
    // Migração única: a meta antiga ficava só neste navegador; um gestor que ainda a tem leva para o banco (vale para todos).
    const legacy = first ? Number(window.localStorage.getItem(GOAL_KEY) ?? "") : 0;
    if (legacy > 0 && !current && data.canEdit && query.preset === "today" && !query.stores) current = await putGoal(Math.round(legacy)).catch(() => null);
    if (first) window.localStorage.removeItem(GOAL_KEY);
    applyGoal(current);
  }, [applyGoal, putGoal]);
  const loadGoalRef = useRef(loadGoal);
  const applyGoalRef = useRef(applyGoal);
  const loadedGoalOnce = useRef(false);
  useEffect(() => {
    loadGoalRef.current = loadGoal;
    applyGoalRef.current = applyGoal;
  }, [loadGoal, applyGoal]);
  const [arrived, setArrived] = useState<Record<string, number>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [fullscreen, setFullscreen] = useState(false);
  const [period, setPeriod] = useState<PeriodPreset>("today");
  const [network, setNetwork] = useState<Network>("propria");
  // "Este ano" é uma visão à parte (meses já somados no servidor); o período anterior continua carregado por trás.
  const [yearView, setYearView] = useState(false);
  const yearState = useYearSales(yearView ? NETWORK_PARAM[network].slice(1) : null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Filtros e vendas da tela no instante em que o modal de exportação abriu (null = fechado).
  const [exportInitial, setExportInitial] = useState<ExportInitial | null>(null);
  const closeExport = useCallback(() => setExportInitial(null), []);
  // Franquias e Ecommerce não têm canal ao vivo nem Meta Geral: "Hoje" sai pela consulta a cada 15 s.
  const franchise = network !== "propria";
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [page, setPage] = useState(1);
  const [loadingPeriod, setLoadingPeriod] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => { setQuery(search); setPage(1); }, 200);
    return () => window.clearTimeout(timer);
  }, [search]);
  const today = dayOfInstant(now.toISOString());
  const isLive = period === "today";
  const range = useMemo(() => periodRange(period, today, { from: customFrom, to: customTo }), [period, today, customFrom, customTo]);
  const rangeValid = isLive || validPeriod(range.from, range.to);
  const soundRef = useRef(false);
  const loadedRef = useRef(false);
  const ordersRef = useRef<LiveOrder[]>([]);
  const toast = useToast();
  const toastRef = useRef(toast);
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  useEffect(() => {
    const stored = window.localStorage.getItem(SOUND_KEY) === "1";
    soundRef.current = stored;
    const timer = window.setTimeout(() => {
      setSound(stored);
      void loadGoalRef.current(true);
    }, 0);
    const clock = window.setInterval(() => setNow(new Date()), 1000);
    const onFullscreen = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(clock);
      document.removeEventListener("fullscreenchange", onFullscreen);
    };
  }, []);

  useEffect(() => {
    // Ao vivo só em "Hoje": nos períodos históricos o canal fica fechado e a carga é por consulta (efeito abaixo).
    // Franquias não têm canal ao vivo: o "Hoje" delas também sai pela consulta (efeito abaixo, a cada 15 s).
    if (!isLive || franchise) return;
    let source: EventSource | null = null;
    let poll: number | null = null;
    let reconnect: number | null = null;
    let closed = false;
    ordersRef.current = [];
    loadedRef.current = false;

    const apply = (incoming: LiveOrder[], replace: boolean, meta: { updatedAt: string; stores: LiveSnapshot["stores"]; returns?: StoreReturn[] }) => {
      const base = replace ? ordersRef.current.filter((order) => incoming.some((item) => item.key === order.key)) : ordersRef.current;
      const { orders: merged, fresh: added } = mergeOrders(base, incoming);
      ordersRef.current = merged;
      setOrders(merged);
      setReturns(meta.returns ?? []);
      setStores(meta.stores);
      setUpdatedAt(meta.updatedAt);
      setError("");
      // A primeira carga não é "nova venda": só o que entra depois de abrir a tela pisca e toca.
      if (loadedRef.current && added.length) {
        const stamp = Date.now();
        setArrived((current) => ({ ...Object.fromEntries(Object.entries(current).filter(([, at]) => stamp - at < 15 * 60_000)), ...Object.fromEntries(added.map((key) => [key, stamp])) }));
        // Venda antiga que chega atrasada no VMSet não toca o alerta nem mostra aviso.
        const recentOrders = merged.filter((order) => added.includes(order.key) && isNewSale(order, stamp, stamp));
        if (soundRef.current && recentOrders.length) notifySale();
        // Aviso no topo da tela: até 3 vendas por rodada; acima disso, um aviso só com o total.
        if (recentOrders.length > 3) {
          const total = recentOrders.reduce((sum, order) => sum + order.amount, 0);
          toastRef.current.success(`${recentOrders.length} novas vendas`, `${formatMoney(total)} no total`, { position: "top", duration: 6000 });
        } else {
          for (const order of recentOrders) {
            toastRef.current.success(`Nova venda · ${formatMoney(order.amount)}`, [order.storeLabel, order.seller, order.summary].filter(Boolean).join(" · "), { position: "top", duration: 6000 });
          }
        }
      }
      loadedRef.current = true;
    };

    const fetchSnapshot = async () => {
      try {
        const response = await fetch("/api/vendas/ao-vivo", { cache: "no-store" });
        const body = (await response.json().catch(() => ({}))) as { data?: LiveSnapshot; error?: string };
        // Trocou de aba/período no meio da consulta: a resposta não é mais desta tela.
        if (closed) return;
        if (!response.ok || !body.data) throw new Error(body.error ?? "Não foi possível carregar as vendas.");
        apply(body.data.orders, true, body.data);
        setStatus((current) => (current === "live" ? current : "polling"));
        // Sem canal ao vivo (rede móvel): a meta acompanha a consulta leve.
        void loadGoalRef.current();
      } catch (cause) {
        if (closed) return;
        setStatus("offline");
        setError(cause instanceof Error ? cause.message : "Sem conexão.");
      }
    };

    const startPolling = () => {
      if (poll !== null) return;
      void fetchSnapshot();
      poll = window.setInterval(() => void fetchSnapshot(), POLL_MS);
    };
    const stopPolling = () => {
      if (poll !== null) window.clearInterval(poll);
      poll = null;
    };

    const connect = () => {
      if (closed) return;
      source?.close();
      source = new EventSource("/api/vendas/ao-vivo/stream");
      source.addEventListener("snapshot", (event) => {
        const data = JSON.parse((event as MessageEvent<string>).data) as Extract<LiveEvent, { type: "snapshot" }>;
        stopPolling();
        setStatus("live");
        apply(data.snapshot.orders, true, data.snapshot);
        // Reconectou: pode ter perdido uma troca de meta enquanto estava fora.
        if (loadedGoalOnce.current) void loadGoalRef.current();
        loadedGoalOnce.current = true;
      });
      source.addEventListener("orders", (event) => {
        const data = JSON.parse((event as MessageEvent<string>).data) as Extract<LiveEvent, { type: "orders" }>;
        stopPolling();
        setStatus("live");
        apply(data.orders, false, data);
      });
      // Meta alterada por qualquer gestor: todas as telas abertas atualizam a barra na hora.
      source.addEventListener("goal", (event) => {
        const data = JSON.parse((event as MessageEvent<string>).data) as Extract<LiveEvent, { type: "goal" }>;
        // Cada tela recarrega a meta do próprio período/filtro (a alteração pode ser de outro período).
        if (!data.store) void loadGoalRef.current();
      });
      source.onerror = () => {
        // Rede móvel instável: segue por consulta leve a cada 15 s e tenta o canal ao vivo de novo em 30 s.
        source?.close();
        source = null;
        startPolling();
        if (reconnect === null) reconnect = window.setTimeout(() => { reconnect = null; connect(); }, 30_000);
      };
    };

    connect();
    const onVisible = () => {
      if (document.visibilityState === "visible" && !source) connect();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      closed = true;
      source?.close();
      stopPolling();
      if (reconnect !== null) window.clearTimeout(reconnect);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isLive, franchise]);

  // Esta semana / Este mês / Personalizado: mesma regra de faturamento (pedido faturado no VMSet, total líquido
  // oficial, dia de Brasília), carregada pelo período; se o período inclui hoje, atualiza a cada 1 min.
  const { from: rangeFrom, to: rangeTo } = range;
  useEffect(() => {
    if ((isLive && !franchise) || !rangeValid) return;
    const controller = new AbortController();
    let timer: number | null = null;
    const load = async (first: boolean) => {
      if (first) setLoadingPeriod(true);
      try {
        const response = await fetch(`/api/vendas/ao-vivo?from=${rangeFrom}&to=${rangeTo}${NETWORK_PARAM[network]}`, { cache: "no-store", signal: controller.signal });
        const body = (await response.json().catch(() => ({}))) as { data?: LiveSnapshot; error?: string };
        if (!response.ok || !body.data) throw new Error(body.error ?? "Não foi possível carregar as vendas do período.");
        ordersRef.current = body.data.orders;
        setOrders(body.data.orders);
        setReturns(body.data.returns ?? []);
        setStores(body.data.stores);
        setUpdatedAt(body.data.updatedAt);
        setStatus(isLive ? "polling" : "period");
        setError("");
      } catch (cause) {
        if (controller.signal.aborted) return;
        setStatus("offline");
        setError(cause instanceof Error ? cause.message : "Sem conexão.");
      } finally {
        if (!controller.signal.aborted) setLoadingPeriod(false);
      }
    };
    void load(true);
    if (rangeTo >= dayOfInstant(new Date().toISOString())) timer = window.setInterval(() => void load(false), isLive ? POLL_MS : PERIOD_REFRESH_MS);
    return () => {
      controller.abort();
      if (timer !== null) window.clearInterval(timer);
    };
  }, [isLive, franchise, network, rangeValid, rangeFrom, rangeTo, reloadKey]);

  // Mesmo período do ano passado (YoY): mesma fonte e regra líquida; os filtros de loja e itens são aplicados na tela.
  const lastYear = useMemo(() => (rangeValid ? yoyRange(period, range) : null), [rangeValid, period, range]);
  // "Este mês": busca o mês cheio do ano passado de uma vez (o YoY parcial usa só os dias pareados dele).
  const lastYearMonth = useMemo(() => (lastYear && period === "month" ? fullMonthLastYear(range.from) : null), [lastYear, period, range.from]);
  const lastYearKey = lastYear ? `${lastYear.from}|${lastYearMonth && lastYearMonth.to > lastYear.to ? lastYearMonth.to : lastYear.to}|${network}` : "";
  const [lastYearData, setLastYearData] = useState<{ key: string; orders: LiveOrder[]; returns: StoreReturn[]; stores: LiveSnapshot["stores"] } | null>(null);
  const [lastYearError, setLastYearError] = useState("");
  useEffect(() => {
    if (!lastYearKey) return;
    const [from, to, keyNetwork] = lastYearKey.split("|");
    const controller = new AbortController();
    let retry: number | null = null;
    setLastYearError("");
    // Falhou (banco fora do ar, serviço reiniciando no deploy): tenta de novo sozinho a cada 20 s, sem precisar recarregar.
    const load = () =>
      fetch(`/api/vendas/ao-vivo?from=${from}&to=${to}${NETWORK_PARAM[keyNetwork as Network] ?? ""}`, { cache: "no-store", signal: controller.signal })
        .then(async (response) => {
          const body = (await response.json().catch(() => ({}))) as { data?: LiveSnapshot; error?: string };
          if (!response.ok || !body.data) throw new Error(body.error ?? "Comparativo indisponível.");
          setLastYearError("");
          setLastYearData({ key: lastYearKey, orders: body.data.orders, returns: body.data.returns ?? [], stores: body.data.stores ?? [] });
        })
        .catch((cause) => {
          if (controller.signal.aborted) return;
          setLastYearError(`${cause instanceof Error ? cause.message : "Comparativo indisponível."} Tentando de novo...`);
          retry = window.setTimeout(() => void load(), 20_000);
        });
    void load();
    return () => {
      controller.abort();
      if (retry !== null) window.clearTimeout(retry);
    };
  }, [lastYearKey, reloadKey]);

  const choosePeriod = (next: PeriodPreset) => {
    if (next === period) return;
    if (next === "custom" && (!customFrom || !customTo)) {
      // Personalizado começa do intervalo que estava na tela (ou do mês), pronto para ajustar.
      const base = period === "today" ? periodRange("month", today) : range;
      setCustomFrom(base.from);
      setCustomTo(base.to);
    }
    ordersRef.current = [];
    setOrders([]);
    setReturns([]);
    setStores([]);
    setArrived({});
    setSelected(null);
    setPage(1);
    if (next === "today") setStatus("connecting");
    setPeriod(next);
  };

  const chooseView = (next: PeriodPreset | "year") => {
    setYearView(next === "year");
    if (next !== "year") choosePeriod(next);
  };

  // Troca de aba (Rede própria ↔ Franquias): mesmo período, lojas e vendedor zerados (são outras lojas).
  const chooseNetwork = (next: Network) => {
    if (next === network) return;
    ordersRef.current = [];
    setOrders([]);
    setReturns([]);
    setStores([]);
    setArrived({});
    setSelected(null);
    setSelectedStores([]);
    setPlace("");
    setSeller(null);
    setPage(1);
    setError("");
    setUpdatedAt(null);
    setStatus("connecting");
    setNetwork(next);
  };

  const currentHour = brHour(now);
  // Recorte de Produto/Marca/Categoria: cada pedido fica só com os itens filtrados (valor e unidades desses itens).
  const itemFiltered = hasItemFilter(itemFilter);
  // Período ou lojas mudaram: a meta do card é a desse recorte (Meta Geral da rede ou soma das lojas filtradas).
  // Lojas conhecidas (deste período e do ano passado, com a UF) e o recorte final: lojas escolhidas dentro do Estado/Região.
  const storeUniverse = useMemo(() => [...new Map([...(yearState.snapshot?.stores ?? []), ...(lastYearData?.stores ?? []), ...stores].map((item) => [item.store, item])).values()], [stores, lastYearData, yearState.snapshot]);
  const scopeCodes = useMemo(() => scopeStores(selectedStores, place, storeUniverse), [selectedStores, place, storeUniverse]);
  const goalQueryKey = rangeValid ? `${period}|${range.from}|${range.to}|${scopeCodes.join(",")}` : "";
  useEffect(() => {
    if (!goalQueryKey) {
      goalQueryRef.current = null;
      return;
    }
    const [preset, from, to, stores] = goalQueryKey.split("|");
    goalQueryRef.current = { preset: preset as PeriodPreset, from, to, stores };
    void loadGoalRef.current();
  }, [goalQueryKey]);
  // WhatsApp ou Campanhas: vale para faturamento, gráfico, rankings, feed e ano passado. As devoluções do VMSet não
  // trazem a origem da venda, então ficam fora (mesmo valor bruto dos cards WhatsApp e Campanhas).
  const source: SaleSource | null = origin === "crm" || origin === "campaign" ? origin : null;
  const allItemOrders = useMemo(() => filterOrdersByItems(orders, itemFilter), [orders, itemFilter]);
  const itemOrders = useMemo(() => ordersOfSource(allItemOrders, source), [allItemOrders, source]);
  const itemReturns = useMemo(() => (source ? [] : filterReturnsByItems(returns, itemFilter)), [returns, itemFilter, source]);
  const storeOrders = useMemo(() => ordersInStores(orders, scopeCodes), [orders, scopeCodes]);
  const scoped = useMemo(() => ordersInStores(itemOrders, scopeCodes), [itemOrders, scopeCodes]);
  const store = scopeCodes.length > 0;
  const scopedReturns = useMemo(() => (scopeCodes.length ? itemReturns.filter((item) => scopeCodes.includes(item.store)) : itemReturns), [itemReturns, scopeCodes]);
  const kpis = useMemo(() => dayKpis(scoped, scopedReturns), [scoped, scopedReturns]);
  const allKpis = useMemo(() => dayKpis(itemOrders, itemReturns), [itemOrders, itemReturns]);
  const itemTotal = useMemo(() => itemTotals(scoped, scopedReturns), [scoped, scopedReturns]);
  const itemOptions = useMemo(() => itemFilterOptions(storeOrders, itemFilter), [storeOrders, itemFilter]);
  const allStores = useMemo(() => {
    const byStore = new Map<string, { amount: number; orders: number }>();
    for (const order of itemOrders) {
      const entry = byStore.get(order.store) ?? { amount: 0, orders: 0 };
      entry.amount += order.amount;
      entry.orders += 1;
      byStore.set(order.store, entry);
    }
    // Faturamento líquido por loja: vendas − devoluções da própria loja.
    for (const [storeKey, amount] of returnsByStore(itemReturns)) {
      const entry = byStore.get(storeKey);
      if (entry) entry.amount -= amount;
    }
    return stores.filter((item) => storeInPlace(item.state, place)).map((item) => ({ ...item, ...(byStore.get(item.store) ?? { amount: 0, orders: 0 }) })).sort((a, b) => b.amount - a.amount || b.orders - a.orders);
  }, [itemOrders, itemReturns, stores, place]);
  const yearStoreList = useMemo(() => (yearState.snapshot ? yearStores(yearState.snapshot, source).filter((item) => storeInPlace(item.state, place)) : []), [yearState.snapshot, place, source]);
  const places = useMemo(() => placeOptions(storeUniverse), [storeUniverse]);
  // Participação sempre sobre todas as vendas do recorte, mesmo com o filtro de origem ligado.
  const shares = useMemo(() => {
    const all = ordersInStores(allItemOrders, scopeCodes);
    return { crm: crmShare(all), campaign: crmShare(all, "campaign") };
  }, [allItemOrders, scopeCodes]);
  // Período que termina hoje: o último dia do ano passado só conta até a mesma hora de agora.
  const yoyCutoff = rangeValid && range.to === today ? clockOf(now.toISOString()) : null;
  // Só os dias pareados entram (ex.: semana que cruza o mês busca 24/11 a 02/12, mas usa só os dias de cada par).
  const lastYearScoped = useMemo(() => {
    if (!lastYear || !lastYearData || lastYearData.key !== lastYearKey) return null;
    const days = new Set(lastYear.days);
    const orders = ordersInStores(filterOrdersByItems(ordersOfSource(lastYearData.orders, source), itemFilter), scopeCodes).filter((order) => days.has(order.day ?? dayOfInstant(order.at)));
    const returns = source ? [] : filterReturnsByItems(lastYearData.returns, itemFilter).filter((item) => (!scopeCodes.length || scopeCodes.includes(item.store)) && days.has(item.day));
    return { orders, returns };
  }, [lastYear, lastYearData, lastYearKey, itemFilter, scopeCodes, source]);
  const lastYearKpis = useMemo(() => {
    if (!lastYear || !lastYearScoped) return null;
    const kpisUntil = dayKpis(ordersUntil(lastYearScoped.orders, lastYear.lastOfTo, yoyCutoff), lastYearScoped.returns);
    // Fechamento do período inteiro no ano passado (sem o corte "até HH:MM"): detalhe secundário do comparativo.
    const full = yoyCutoff ? dayKpis(lastYearScoped.orders, lastYearScoped.returns).revenue : kpisUntil.revenue;
    return { ...kpisUntil, fullRevenue: full };
  }, [lastYear, lastYearScoped, yoyCutoff]);
  // Faturamento líquido, pedidos e ticket do mês cheio do ano passado, com os mesmos filtros de loja e itens.
  const lastYearMonthKpis = useMemo(() => {
    if (!lastYearMonth || !lastYearData || lastYearData.key !== lastYearKey) return null;
    const inMonth = (day: string) => day >= lastYearMonth.from && day <= lastYearMonth.to;
    const orders = ordersInStores(filterOrdersByItems(ordersOfSource(lastYearData.orders, source), itemFilter), scopeCodes).filter((order) => inMonth(order.day ?? dayOfInstant(order.at)));
    const returns = source ? [] : filterReturnsByItems(lastYearData.returns, itemFilter).filter((item) => (!scopeCodes.length || scopeCodes.includes(item.store)) && inMonth(item.day));
    return dayKpis(orders, returns);
  }, [lastYearMonth, lastYearData, lastYearKey, itemFilter, scopeCodes, source]);
  // Hoje: hora a hora; períodos: dia a dia (destaque no dia de hoje, se estiver no intervalo).
  // Série "Ano passado": cada barra recebe o dia pareado (mesmo pareamento do card; nunca mistura outro mês).
  const hourly = useMemo<ChartPoint[]>(() => {
    const series: ChartPoint[] = isLive ? hourlySeries(scoped, currentHour) : dailySeries(scoped, rangeFrom, rangeTo);
    if (!lastYear || !lastYearScoped) return series;
    const tag = (day: string) => `${weekdayOf(day)}, ${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
    if (isLive) {
      const byHour = new Map(hourlySeries(lastYearScoped.orders).map((point) => [point.hour, point.revenue]));
      return series.map((point) => ({ ...point, lastYear: byHour.get(point.hour) ?? 0, lastYearLabel: tag(lastYear.lastOfTo) }));
    }
    const pairOf = new Map(lastYear.pairs.map((item) => [item.day, item.last]));
    const byDay = new Map(dailySeries(lastYearScoped.orders, lastYear.from, lastYear.to).map((point) => [point.day, point.revenue]));
    return series.map((point) => {
      const last = pairOf.get((point as HourPoint & { day?: string }).day ?? "");
      return last ? { ...point, lastYear: byDay.get(last) ?? 0, lastYearLabel: tag(last) } : point;
    });
  }, [isLive, scoped, currentHour, rangeFrom, rangeTo, lastYear, lastYearScoped]);
  const highlight = isLive ? currentHour : (hourly as (HourPoint & { day?: string })[]).find((point) => point.day === today)?.hour ?? -1;
  const storeRanking = useMemo(() => storeLeaders(allStores), [allStores]);
  const sellerRanking = useMemo(() => sellerLeaders(scoped), [scoped]);
  const sellerName = seller ? seller.slice(seller.indexOf("|") + 1) : null;
  const kindMix = useMemo(() => mixByKind(scoped), [scoped]);
  const paymentMix = useMemo(() => mixByPayment(scoped), [scoped]);
  const topStoreKeys = useMemo(() => new Set(allStores.slice(0, 3).map((item) => item.store)), [allStores]);
  const feed = useMemo(() => searchOrders(scoped, query).filter((order) => {
    if (seller && sellerKey(order) !== seller) return false;
    if (origin === "top" && !topStoreKeys.has(order.store)) return false;
    return true;
  }), [scoped, origin, query, topStoreKeys, seller]);
  const paged = useMemo(() => paginate(feed, page, PAGE_SIZE), [feed, page]);
  const revenue = useAnimatedNumber(kpis.revenue);
  // Pico e comparativo só com horas reais já vividas (a barra "Sem hora" e horas futuras ficam fora).
  const peak = hourly.reduce<HourPoint | null>((best, point) => (point.hour >= 0 && (!isLive || point.hour <= currentHour) && point.revenue > (best?.revenue ?? 0) ? point : best), null);
  const nowPoint = hourly.find((point) => point.hour === highlight);
  const prevPoint = highlight > 0 ? hourly.find((point) => point.hour === highlight - 1) : undefined;
  const suffix = PERIOD_SUFFIX[period];
  const sourcePrefix = source ? `${SOURCE_LABEL[source]} · ` : "";
  const rangeLabel = range.from === range.to ? shortDate(range.from) : `${shortDate(range.from)} a ${shortDate(range.to)}`;
  const rangeDays = rangeValid ? Math.round((new Date(`${range.to}T12:00:00Z`).getTime() - new Date(`${range.from}T12:00:00Z`).getTime()) / 86_400_000) + 1 : 0;
  const selectedOrder = selected ? orders.find((order) => order.key === selected) ?? null : null;
  const storeLabel = !store ? "" : selectedStores.length ? storeSelectionLabel(storeUniverse, selectedStores) : placeLabel(place);
  const newCount = scoped.filter((order) => isNewSale(order, now, arrived[order.key])).length;

  const pickStores = useCallback((next: string[]) => {
    setSelectedStores(next);
    setPage(1);
  }, []);
  const pickItems = (key: keyof ItemFilter, next: string[]) => {
    setItemFilter((current) => ({ ...current, [key]: next }));
    setPage(1);
  };
  // Estado/Região novo: lojas escolhidas fora dele saem da seleção.
  const pickPlace = (next: string) => {
    setPlace(next);
    if (next) setSelectedStores((current) => current.filter((code) => storeInPlace(storeUniverse.find((item) => item.store === code)?.state, next)));
    setPage(1);
  };
  const clearFilters = () => {
    setSelectedStores([]);
    setPlace("");
    setItemFilter(EMPTY_ITEM_FILTER);
    if (source) setOrigin("all");
    setPage(1);
  };
  const toggleSource = useCallback((value: SaleSource) => {
    setOrigin((current) => (current === value ? "all" : value));
    setPage(1);
  }, []);
  const activeChips: { key: string; label: string; remove: () => void }[] = [
    ...(source ? [{ key: "source", label: `Só ${SOURCE_LABEL[source]}`, remove: () => toggleSource(source) }] : []),
    ...(place ? [{ key: "place", label: placeLabel(place), remove: () => pickPlace("") }] : []),
    ...selectedStores.map((code) => ({ key: `s-${code}`, label: storeUniverse.find((item) => item.store === code)?.storeLabel ?? `Loja ${code}`, remove: () => pickStores(selectedStores.filter((item) => item !== code)) })),
    // O ano é somado por loja: categoria, marca e produto não se aplicam nele.
    ...(yearView ? [] : (["categories", "brands", "products"] as const)).flatMap((key) => itemFilter[key].map((value) => ({ key: `${key}-${value}`, label: value, remove: () => pickItems(key, itemFilter[key].filter((item) => item !== value)) }))),
  ];
  const extraFilterCount = (place ? 1 : 0) + (yearView ? 0 : itemFilter.categories.length + itemFilter.brands.length + itemFilter.products.length);
  const pickSeller = (next: string | null) => {
    setSeller(next);
    setPage(1);
    if (next) setTab("feed");
  };
  const pickOrigin = (value: Origin) => {
    setOrigin(value);
    setPage(1);
  };
  const toggleSound = () => {
    const next = !sound;
    setSound(next);
    soundRef.current = next;
    window.localStorage.setItem(SOUND_KEY, next ? "1" : "0");
    if (next) notifySale();
  };
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };
  const saveGoal = (value: number | null) => {
    const previous = goal;
    setGoal(value);
    putGoal(value)
      .then((saved) => {
        applyGoal(saved);
        toast.success("Meta salva", "Atualiza também a Meta Geral em /vendas/metas e vale para todos que acompanham o painel.");
      })
      .catch((cause) => {
        setGoal(previous);
        toast.error("Meta não salva", cause instanceof Error ? cause.message : "Tente de novo.");
      });
  };
  const pillStatus: Status = !yearView ? status : yearState.error ? "offline" : yearState.snapshot ? "period" : "connecting";
  const pillUpdatedAt = yearView ? yearState.snapshot?.updatedAt ?? null : updatedAt;
  const openExport = () => {
    if (yearView) {
      // A planilha é por produto e vai até 93 dias: a partir do ano, abre no mês atual.
      setExportInitial({ network, period: "month", ...periodRange("month", today), place, items: EMPTY_ITEM_FILTER, stores: selectedStores, sellers: [], data: null });
      return;
    }
    const loaded = rangeValid && !loadingPeriod && (status === "live" || status === "polling" || status === "period");
    setExportInitial({
      network, period, from: range.from, to: range.to, place, items: itemFilter,
      // Vendedor do ranking é "loja|nome": o relatório abre na loja dele.
      stores: seller ? [seller.slice(0, seller.indexOf("|"))] : selectedStores,
      sellers: seller ? [seller.slice(seller.indexOf("|") + 1)] : [],
      data: loaded ? { orders, stores } : null,
    });
  };
  const mobileOnly = (value: MobileTab) => (tab === value ? "" : "max-md:hidden");
  const iconButton = "grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-xl border transition-colors";
  const pill = (active: boolean) => `inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition-colors ${active ? "bg-[#051647] text-white shadow-sm dark:bg-[#C4D600] dark:text-[#051647]" : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:text-white"}`;

  return (
    <main className="w-full min-w-0 space-y-4 pb-16 md:pb-10">
      {/* Sem fixar no topo no celular: com abas e filtros o cabeçalho ocupava metade da tela ao rolar o feed. */}
      <header className="relative -mx-3 space-y-2.5 border-b border-slate-200/60 bg-white/85 px-3 pb-2.5 pt-3 dark:border-white/5 dark:bg-[#051647]/85 md:static md:mx-0 md:border-0 md:bg-transparent md:px-0 md:pt-0 md:backdrop-blur-none md:dark:bg-transparent">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-[#051647] dark:text-white md:text-2xl">Vendas ao vivo</h1>
            <p className="mt-1 text-sm text-slate-500 max-md:hidden">Cada venda da rede assim que entra no VMSET, com a meta do dia.</p>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="max-sm:hidden"><StatusPill status={pillStatus} updatedAt={pillUpdatedAt} now={now} /></span>
            <button type="button" onClick={openExport} aria-label="Exportar relatório" title="Exportar relatório em planilha (.xlsx)" className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 px-2.5 text-sm font-semibold text-slate-600 transition-colors hover:text-slate-900 dark:border-white/10 dark:text-slate-300 dark:hover:text-white">
              <FileSpreadsheet className="h-5 w-5" /><span className="max-sm:hidden">Exportar relatório</span>
            </button>
            <button type="button" onClick={toggleSound} aria-pressed={sound} title={sound ? "Desligar alerta de nova venda" : "Ligar alerta (som e vibração) a cada nova venda"} className={`${iconButton} ${sound ? "border-[#002187]/40 bg-[#002187]/10 text-[#002187] dark:text-[#C4D600]" : "border-slate-200 text-slate-500 hover:text-slate-800 dark:border-white/10 dark:text-slate-400"}`}>
              {sound ? <Bell className="h-5 w-5" /> : <BellOff className="h-5 w-5" />}
            </button>
            <button type="button" onClick={toggleFullscreen} title={fullscreen ? "Sair da tela cheia" : "Tela cheia"} className={`${iconButton} border-slate-200 text-slate-500 hover:text-slate-800 dark:border-white/10 dark:text-slate-400`}>
              {fullscreen ? <Minimize className="h-5 w-5" /> : <Expand className="h-5 w-5" />}
            </button>
          </div>
        </div>
        <div role="tablist" aria-label="Rede" className="flex min-w-0 gap-1 border-b border-slate-200 dark:border-white/10">
          {NETWORK_TABS.map(({ value, label, icon: Icon }) => {
            const active = network === value;
            return (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => chooseNetwork(value)}
                className={`-mb-px inline-flex h-10 min-w-0 cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-sm font-semibold transition-colors ${active ? "border-[#C4D600] text-[#051647] dark:text-white" : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"}`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? "text-[#002187] dark:text-[#C4D600]" : ""}`} />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>
        <div className="sm:hidden"><StatusPill status={pillStatus} updatedAt={pillUpdatedAt} now={now} /></div>
        <div className="flex min-w-0 flex-col gap-2 lg:flex-row lg:items-center">
          <div className="-mx-3 overflow-x-auto px-3 [scrollbar-width:none] md:mx-0 md:px-0">
            <SegmentedControl<PeriodPreset | "year"> label="Período" value={yearView ? "year" : period} onChange={chooseView} options={PERIOD_OPTIONS} />
          </div>
          <div className="grid min-w-0 grid-cols-2 gap-2 lg:flex lg:flex-1 lg:items-center">
            <div className="min-w-0 lg:w-72 lg:shrink-0">
              <StoreMultiSelect options={yearView ? yearStoreList : allStores} selected={selectedStores} onChange={pickStores} />
            </div>
            <label className={`relative min-w-0 lg:flex-1 ${yearView ? "hidden" : ""}`}>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Escape") setSearch(""); }}
                placeholder="Buscar por vendedor, cliente, produto ou pedido..."
                aria-label="Buscar vendas por vendedor, cliente, produto ou pedido"
                className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-[#002187] dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100 dark:focus:border-[#C4D600] [&::-webkit-search-cancel-button]:hidden"
              />
              {search && (
                <button type="button" onClick={() => setSearch("")} aria-label="Limpar busca" className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 cursor-pointer place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              )}
            </label>
          </div>
        </div>
        {/* Celular: estado, categoria, marca e produto ficam atrás de um botão para o faturamento aparecer logo na tela. */}
        <button type="button" onClick={() => setFiltersOpen((open) => !open)} aria-expanded={filtersOpen} className="flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 sm:hidden dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200">
          <span className="flex min-w-0 items-center gap-2"><SlidersHorizontal className="h-4 w-4 shrink-0 text-slate-400" /><span className="truncate">Mais filtros</span>
            {extraFilterCount > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#051647] px-1.5 text-[11px] font-bold text-white dark:bg-[#C4D600] dark:text-[#051647]">{extraFilterCount}</span>}
          </span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${filtersOpen ? "rotate-180" : ""}`} />
        </button>
        <div className={`grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4 ${filtersOpen ? "" : "max-sm:hidden"}`}>
          {places.length > 0 && (
            <div className="min-w-0 [&>button]:w-full [&>button]:max-w-none">
              <FilterSelect icon={MapPin} label="Estado ou região" allLabel="Todos os estados" value={place} options={places} onChange={pickPlace} />
            </div>
          )}
          {!yearView && (
            <>
              <ItemMultiSelect icon={Tags} noun="categoria" plural="categorias" options={itemOptions.categories} selected={itemFilter.categories} onChange={(next) => pickItems("categories", next)} />
              <ItemMultiSelect icon={BadgeCheck} noun="marca" plural="marcas" options={itemOptions.brands} selected={itemFilter.brands} onChange={(next) => pickItems("brands", next)} />
              <ItemMultiSelect icon={Package} noun="produto, modelo ou referência" plural="produtos" allLabel="Todos os produtos" options={itemOptions.products} selected={itemFilter.products} onChange={(next) => pickItems("products", next)} />
            </>
          )}
        </div>
        {activeChips.length > 0 && (
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {activeChips.map((chip) => (
              <span key={chip.key} className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-lg bg-[#002187]/10 py-1 pl-2 pr-1 text-xs font-semibold text-[#002187] dark:bg-[#C4D600]/15 dark:text-[#C4D600]">
                <span className="min-w-0 truncate">{chip.label}</span>
                <button type="button" onClick={chip.remove} aria-label={`Remover filtro ${chip.label}`} className="grid h-5 w-5 shrink-0 cursor-pointer place-items-center rounded-md hover:bg-black/10 dark:hover:bg-white/10"><X className="h-3 w-3" /></button>
              </span>
            ))}
            <button type="button" onClick={clearFilters} className="cursor-pointer rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white">Limpar filtros</button>
          </div>
        )}
        <div className={`flex min-w-0 flex-col gap-2 lg:flex-row lg:items-center ${!yearView && (period === "custom" || (!isLive && rangeValid)) ? "" : "hidden"}`}>
          {period === "custom" && (
            <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
              <label className="flex items-center gap-1.5 font-semibold text-slate-500 dark:text-slate-400">
                Início
                <input type="date" value={customFrom} max={customTo || today} onChange={(event) => { setCustomFrom(event.target.value); setPage(1); }} aria-label="Data de início" className="h-9 cursor-pointer rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-800 outline-none focus:border-[#002187] dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100 dark:[color-scheme:dark]" />
              </label>
              <label className="flex items-center gap-1.5 font-semibold text-slate-500 dark:text-slate-400">
                Fim
                <input type="date" value={customTo} min={customFrom || undefined} max={today} onChange={(event) => { setCustomTo(event.target.value); setPage(1); }} aria-label="Data de fim" className="h-9 cursor-pointer rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-800 outline-none focus:border-[#002187] dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100 dark:[color-scheme:dark]" />
              </label>
              {!rangeValid && <span role="alert" className="font-semibold text-red-600 dark:text-red-400">Escolha início e fim (até {MAX_PERIOD_DAYS} dias).</span>}
            </div>
          )}
          {!isLive && rangeValid && (
            <p className="flex min-w-0 items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <CalendarDays className="h-4 w-4 shrink-0 text-[#002187]" />
              <span className="font-semibold tabular-nums text-slate-700 dark:text-slate-200">{rangeLabel}</span>
              <span>· {rangeDays} {rangeDays === 1 ? "dia" : "dias"}</span>
              <button type="button" onClick={() => setReloadKey((value) => value + 1)} disabled={loadingPeriod} title="Atualizar agora" className="grid h-7 w-7 cursor-pointer place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:cursor-wait dark:hover:bg-white/10 dark:hover:text-white">
                {loadingPeriod ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              </button>
            </p>
          )}
        </div>
      </header>

      {yearView && (
        <YearView state={yearState} stores={yearStoreList} codes={scopeCodes} selectedStores={selectedStores} onPickStores={pickStores}
          scopeLabel={`${NETWORK_PREFIX[network]}${sourcePrefix}${store ? `${storeLabel} · ` : ""}`} source={source} onToggleSource={toggleSource} isDark={isDark} />
      )}

      {!yearView && <>
      {error && status === "offline" && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">{error}</p>}

      <div className="grid min-w-0 gap-4 lg:grid-cols-12">
        <section className="relative min-w-0 overflow-hidden rounded-3xl bg-gradient-to-br from-[#07163B] via-[#0a1d4d] to-[#0D255E] p-4 text-white shadow-xl sm:p-5 lg:col-span-5 lg:p-6">
          <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(196,214,0,0.28),transparent_65%)]" aria-hidden />
          <div className="pointer-events-none absolute -bottom-24 -left-10 h-56 w-56 rounded-full bg-[radial-gradient(circle,rgba(0,33,135,0.55),transparent_70%)]" aria-hidden />
          <div className="@container relative min-w-0">
            <div className="flex items-center justify-between gap-2">
              <p className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-white/70"><BadgeDollarSign className="h-4 w-4 shrink-0 text-[#C4D600]" /><span className="truncate">Faturamento {NETWORK_PREFIX[network]}{sourcePrefix}{store ? `${storeLabel} · ` : ""}{suffix}</span></p>
              {newCount > 0 && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#C4D600] px-2 py-0.5 text-[10px] font-extrabold uppercase text-[#051647]"><Zap className="h-3 w-3" />{newCount} {newCount === 1 ? "nova" : "novas"}</span>}
            </div>
            {/* Fonte pela largura do card (cqw): "R$ 1.500.000,00" cabe numa linha do celular de 360px ao desktop. */}
            <p className="mt-1 whitespace-nowrap text-[length:clamp(1.5rem,10.5cqw,3.75rem)] font-extrabold leading-none tabular-nums tracking-tight text-white">{formatMoney(revenue)}</p>
            {/* Líquido do VMSET: devolução de pedido de outro dia (inclusive troca/refaturamento) abate no dia da nota de devolução. */}
            {kpis.returns > 0 && (
              <details className="group mt-1.5 min-w-0 text-[11px] text-white/75">
                <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums [&::-webkit-details-marker]:hidden" title="Faturamento líquido, como no relatório do VMSET: vendas menos devoluções de clientes do período (a devolução de um pedido de outro dia abate no dia em que foi devolvida).">
                  <span className="whitespace-nowrap">Vendas {formatMoney(kpis.revenue + kpis.returns)}</span>
                  <span className="whitespace-nowrap font-semibold text-[#F7915E]">− {formatMoney(kpis.returns)} em devoluções</span>
                  {returnRate(kpis.revenue + kpis.returns, kpis.returns) && (
                    <span className="inline-flex items-baseline gap-1 whitespace-nowrap rounded-lg bg-[#F7915E]/15 px-2 py-1 text-[#F7915E] ring-1 ring-[#F7915E]/40" title="Devoluções divididas pelas vendas do período (antes de descontar as devoluções).">
                      <strong className="text-xl font-extrabold leading-none sm:text-2xl">{returnRate(kpis.revenue + kpis.returns, kpis.returns)}</strong>
                      <span className="text-[11px] font-semibold">de devolução</span>
                    </span>
                  )}
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                <ul className="mt-1.5 max-h-40 space-y-1 overflow-y-auto rounded-xl bg-white/5 p-2 ring-1 ring-white/10">
                  {scopedReturns.map((item, index) => (
                    <li key={`${item.store}-${item.order}-${item.description ?? ""}-${index}`} className="flex min-w-0 items-start justify-between gap-2">
                      <span className="min-w-0 break-words">
                        <span className="font-semibold text-white">{stores.find((entry) => entry.store === item.store)?.storeLabel ?? `Loja ${item.store}`}</span>
                        {item.order ? ` · pedido ${item.order}` : ""}
                        {item.description ? ` · ${item.description}` : ""}
                      </span>
                      <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-[#F7915E]">− {formatMoney(item.amount)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-[10px] text-white/55">Devolução de pedido de outro dia (inclusive troca ou refaturamento) abate no dia em que foi devolvida, como no relatório do VMSET.</p>
              </details>
            )}
            {store && allKpis.revenue > 0 && <p className="mt-1.5 text-xs text-white/70"><span className="font-bold text-[#C4D600]">{percent((kpis.revenue / allKpis.revenue) * 100)}</span> do faturamento total{source ? ` de ${SOURCE_LABEL[source]}` : ""} ({formatMoney(allKpis.revenue)})</p>}
            {itemFiltered && (
              <div className="mt-2 grid grid-cols-2 gap-2" title="Só os itens do filtro (produto, marca, categoria), sem o resto do pedido, já descontadas as devoluções desses itens.">
                <div className="min-w-0 rounded-xl bg-[#C4D600]/15 px-2.5 py-1.5 ring-1 ring-[#C4D600]/30">
                  <p className="text-[10px] font-medium uppercase tracking-wide text-[#C4D600]">Quantidade vendida</p>
                  <p className="whitespace-nowrap text-base font-bold tabular-nums sm:text-lg">{itemTotal.units.toLocaleString("pt-BR")} un.</p>
                  {itemTotal.returnedUnits > 0 && <p className="truncate text-[10px] tabular-nums text-white/60">{itemTotal.soldUnits} vendidas − {itemTotal.returnedUnits} devolvidas</p>}
                </div>
                <div className="min-w-0 rounded-xl bg-white/[0.07] px-2.5 py-1.5 ring-1 ring-white/10">
                  <p className="text-[10px] font-medium uppercase tracking-wide text-white/60">Valor vendido</p>
                  <p className="whitespace-nowrap text-base font-bold tabular-nums sm:text-lg">{compactMoney(itemTotal.amount)}</p>
                  <p className="truncate text-[10px] text-white/60">só dos itens filtrados</p>
                </div>
              </div>
            )}
            {/* A Meta Geral é da rede própria: não aparece na aba Franquias. */}
            {!franchise && !itemFiltered && !source && rangeValid && (goal !== null || (!store && goalInfo.canEdit)) && (
              <GoalBar revenue={kpis.revenue} goal={goal} canEdit={goalInfo.canEdit && !store} updatedBy={goalInfo.updatedBy} onChange={saveGoal}
                title={goalTitle(period, goalInfo.source)} note={goalInfo.label} />
            )}
            {!isLive && rangeValid && <p className="mt-1.5 text-xs tabular-nums text-white/70">{rangeLabel}{loadingPeriod && <Loader2 className="ml-1.5 inline h-3.5 w-3.5 animate-spin" />}</p>}
            <div className="mt-3"><HeroSpark data={hourly} /></div>
            {/* 2 x 2 em qualquer largura: Pedidos e Ticket em cima, WhatsApp e Campanhas (filtros) embaixo. */}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="min-w-0 overflow-hidden rounded-2xl bg-white/[0.07] p-2.5 ring-1 ring-white/10 @xl:p-3">
                <p className="flex min-w-0 items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-white/60"><ShoppingBag className="h-3.5 w-3.5 shrink-0" /><span className="truncate">Pedidos</span></p>
                <p className="mt-0.5 truncate whitespace-nowrap text-base font-bold tabular-nums @xl:text-xl @3xl:text-2xl">{kpis.orders}</p>
                {lastYear && lastYearKpis && <LastYearLine label={lastYear.lastOfTo.slice(0, 4)} current={kpis.orders} previous={lastYearKpis.orders} format={(value) => value.toLocaleString("pt-BR")} title="Pedidos no mesmo período do ano passado" />}
                {lastYearMonth && lastYearMonthKpis && <LastYearLine label="Mês cheio" current={kpis.orders} previous={lastYearMonthKpis.orders} format={(value) => value.toLocaleString("pt-BR")} title="Pedidos do mês inteiro fechado do ano passado" />}
              </div>
              <div className="min-w-0 overflow-hidden rounded-2xl bg-white/[0.07] p-2.5 ring-1 ring-white/10 @xl:p-3">
                <p className="flex min-w-0 items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-white/60"><Receipt className="h-3.5 w-3.5 shrink-0" /><span className="truncate">Ticket médio</span></p>
                <p className="mt-0.5 truncate whitespace-nowrap text-base font-bold tabular-nums @xl:text-xl @3xl:text-2xl" title={kpis.orders ? formatMoney(kpis.ticket) : undefined}>{kpis.orders ? compactMoney(kpis.ticket) : "—"}</p>
                {lastYear && lastYearKpis && <LastYearLine label={lastYear.lastOfTo.slice(0, 4)} current={kpis.ticket} previous={lastYearKpis.ticket} format={formatMoney} title="Ticket médio no mesmo período do ano passado" />}
                {lastYearMonth && lastYearMonthKpis && <LastYearLine label="Mês cheio" current={kpis.ticket} previous={lastYearMonthKpis.ticket} format={formatMoney} title="Ticket médio do mês inteiro fechado do ano passado" />}
              </div>
              <SourceCards shares={shares} active={source} onToggle={toggleSource} />
            </div>
            {lastYear && <YoyCompare current={kpis.revenue} previous={lastYearKpis?.revenue ?? null} fullDay={yoyCutoff && lastYearKpis ? lastYearKpis.fullRevenue : null} period={period} label={yoyLabel(period, { from: lastYear.pairs[0].last, to: lastYear.lastOfTo }, yoyCutoff)} pairs={yoyPairsDetail(lastYear.pairs)} error={lastYearError} />}
            {lastYearMonth && <LastYearMonthBar revenue={kpis.revenue} fullMonth={lastYearMonthKpis?.revenue ?? null} month={lastYearMonth} error={lastYearError} />}
          </div>
        </section>

        <section className={`${cardClass} flex min-w-0 flex-col p-4 lg:col-span-7 lg:p-5 ${mobileOnly("chart")}`}>
          <SectionTitle icon={Activity} title={isLive ? "Ritmo hora a hora" : "Ritmo dia a dia"} hint={isLive ? "Barras: vendas por hora do pedido (pedido de dia anterior entra na hora da nota; Sem hora = pedido sem hora registrada no VMSet; devoluções abatidas só no total) · linha: pedidos · hora atual em verde" : "Barras: faturamento por dia · linha: pedidos · hoje em verde"}>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {peak && <span className="inline-flex items-center gap-1 rounded-lg bg-[#F7915E]/15 px-2 py-1 font-semibold text-[#c25a26] dark:text-[#F7915E]"><TrendingUp className="h-3.5 w-3.5" />Pico {peak.label} · {compactMoney(peak.revenue)}</span>}
              {nowPoint && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-[#C4D600]/20 px-2 py-1 font-semibold text-[#051647] dark:text-[#C4D600]">
                  <LivePulse className="bg-[#9aa800] dark:bg-[#C4D600]" />{isLive ? "Agora" : "Hoje"} {nowPoint.label} · {compactMoney(nowPoint.revenue)}
                  {prevPoint && prevPoint.revenue > 0 && <span className="opacity-70">({nowPoint.revenue >= prevPoint.revenue ? "+" : ""}{percent(((nowPoint.revenue - prevPoint.revenue) / prevPoint.revenue) * 100)} vs {prevPoint.label})</span>}
                </span>
              )}
            </div>
          </SectionTitle>
          <div className="h-[240px] min-w-0 lg:h-auto lg:min-h-[260px] lg:flex-1">
            <HourlyChart data={hourly} currentHour={highlight} isDark={isDark} />
          </div>
        </section>
      </div>

      <div className="md:hidden">
        <SegmentedControl<MobileTab> label="Seções" value={tab} onChange={setTab} options={[{ value: "feed", label: "Feed ao vivo" }, { value: "rank", label: "Lojas & vendedores" }, { value: "chart", label: isLive ? "Hora a hora" : "Dia a dia" }]} />
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-12">
        <section aria-live="polite" className={`${cardClass} min-w-0 p-3 sm:p-4 lg:col-span-7 lg:p-5 ${mobileOnly("feed")}`}>
          <SectionTitle icon={LayoutList} title={`Feed de vendas${storeLabel ? ` · ${storeLabel}` : ""}`} hint={`${feed.length} ${feed.length === 1 ? "pedido" : "pedidos"} · toque para ver os detalhes`} />
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 [scrollbar-width:none]">
              <button type="button" onClick={() => pickOrigin("all")} className={pill(origin === "all")}>Todas</button>
              <button type="button" onClick={() => pickOrigin("crm")} className={pill(origin === "crm")}><MessageCircle className="h-3.5 w-3.5" />Via WhatsApp/CRM</button>
              <button type="button" onClick={() => pickOrigin("campaign")} className={pill(origin === "campaign")}><Megaphone className="h-3.5 w-3.5" />Campanhas</button>
              <button type="button" onClick={() => pickOrigin("top")} className={pill(origin === "top")}><Trophy className="h-3.5 w-3.5" />Top lojas</button>
            </div>
            {sellerName && (
              <button type="button" onClick={() => pickSeller(null)} title="Mostrar todos os vendedores" className="inline-flex h-8 min-w-0 cursor-pointer items-center gap-1.5 self-start rounded-full bg-[#051647] px-3 text-xs font-semibold text-white hover:bg-[#002187] dark:bg-[#C4D600] dark:text-[#051647] sm:ml-auto">
                <UserRound className="h-3.5 w-3.5 shrink-0" /><span className="max-w-[14rem] truncate">{sellerName}</span><X className="h-3.5 w-3.5 shrink-0" />
              </button>
            )}
            {query.trim() && (
              <button type="button" onClick={() => setSearch("")} className="inline-flex h-8 min-w-0 cursor-pointer items-center gap-1.5 self-start rounded-full bg-[#C4D600]/20 px-3 text-xs font-semibold text-[#051647] hover:bg-[#C4D600]/30 dark:text-[#C4D600] sm:ml-auto">
                <Search className="h-3.5 w-3.5 shrink-0" /><span className="max-w-[14rem] truncate">&ldquo;{query.trim()}&rdquo;</span><X className="h-3.5 w-3.5 shrink-0" />
              </button>
            )}
          </div>
          {(status === "connecting" || loadingPeriod) && orders.length === 0 ? (
            <ul className="space-y-2.5">{[0, 1, 2, 3].map((index) => <li key={index} className="h-[104px] animate-pulse rounded-2xl bg-slate-100 dark:bg-white/[0.04]" />)}</ul>
          ) : feed.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-400 dark:border-white/10">{scoped.length || source ? "Nenhuma venda com esse filtro." : isLive ? `Nenhuma venda faturada hoje${store ? " nesta loja" : ""} ainda.` : `Nenhuma venda faturada no período${store ? " nesta loja" : ""}.`}</p>
          ) : (
            <>
              <ul className="custom-scrollbar space-y-2.5 lg:max-h-[760px] lg:overflow-y-auto lg:pr-1">
                {paged.items.map((order) => <SaleCard key={order.key} order={order} now={now} today={today} arrivedAt={arrived[order.key]} onOpen={() => setSelected(order.key)} />)}
              </ul>
              {paged.pages > 1 && (
                <nav aria-label="Páginas do feed" className="mt-3 flex items-center justify-between gap-2 text-xs">
                  <button type="button" onClick={() => setPage(paged.page - 1)} disabled={paged.page <= 1} className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-xl border border-slate-200 px-3 font-semibold text-slate-600 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/10 dark:text-slate-300"><ChevronLeft className="h-4 w-4" />Anterior</button>
                  <span className="tabular-nums text-slate-500 dark:text-slate-400">Página <b className="text-slate-800 dark:text-slate-100">{paged.page}</b> de {paged.pages} · {(paged.page - 1) * PAGE_SIZE + 1}–{Math.min(paged.page * PAGE_SIZE, paged.total)} de {paged.total}</span>
                  <button type="button" onClick={() => setPage(paged.page + 1)} disabled={paged.page >= paged.pages} className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-xl border border-slate-200 px-3 font-semibold text-slate-600 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/10 dark:text-slate-300">Próxima<ChevronRight className="h-4 w-4" /></button>
                </nav>
              )}
            </>
          )}
        </section>

        <aside className={`min-w-0 space-y-4 lg:col-span-5 ${mobileOnly("rank")}`}>
          <LeaderboardCard
            title={`Top lojas ${suffix}`}
            icon={Trophy}
            kind="store"
            items={storeRanking}
            countLabel={(count) => `${count} ${count === 1 ? "loja ativa" : "lojas ativas"}`}
            hint="toque para filtrar"
            activeKeys={selectedStores}
            onSelect={(key) => pickStores(selectedStores.includes(key) ? selectedStores.filter((code) => code !== key) : [...selectedStores, key])}
            emptyText="Sem vendas ainda."
          />

          <LeaderboardCard
            title={`Top vendedores ${suffix}`}
            icon={Users}
            kind="seller"
            items={sellerRanking}
            countLabel={(count) => `${count} ${count === 1 ? "consultor" : "consultores"}`}
            hint={storeLabel || "todas as lojas"}
            activeKeys={seller ? [seller] : []}
            onSelect={(key) => pickSeller(seller === key ? null : key)}
            emptyText="Sem vendas com vendedor ainda."
          />

          <section className={`${cardClass} p-4 lg:p-5`}>
            <SectionTitle icon={Package} title={`Mix ${suffix}`}hint="Participação no faturamento" />
            {scoped.length === 0 ? (
              <p className="text-sm text-slate-400">Sem vendas ainda.</p>
            ) : (
              <div className="space-y-4">
                <div>
                  <p className="mb-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">Categoria</p>
                  <MixBars slices={kindMix} colorOf={(key) => KIND_COLOR[key as CategoryKind] ?? "#94a3b8"} />
                </div>
                <div>
                  <p className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400"><CreditCard className="h-3.5 w-3.5" />Pagamento</p>
                  <MixBars slices={paymentMix} colorOf={(_, index) => PAYMENT_COLORS[index % PAYMENT_COLORS.length]} />
                </div>
              </div>
            )}
          </section>
        </aside>
      </div>
      </>}

      {selectedOrder &&<OrderDrawer order={selectedOrder} now={now} today={today} onClose={() => setSelected(null)} />}
      {exportInitial && <ExportReportDialog today={today} onClose={closeExport} initial={exportInitial} />}
    </main>
  );
}
