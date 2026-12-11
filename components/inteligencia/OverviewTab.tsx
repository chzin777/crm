"use client";

import { useId, useMemo, useState } from "react";
import { motion } from "motion/react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  AlertTriangle, ArrowDownRight, ArrowLeftRight, ArrowRight, ArrowUpRight, BadgeDollarSign, Boxes, ChartNoAxesCombined, CreditCard, Glasses, MapPinned, PackageX, Receipt, ShoppingBag, Sparkles, Store, Tags, Trophy, Undo2, Users,
  type LucideIcon,
} from "lucide-react";
import type { OverviewReport, ReplenishSummary, Slice, StoreRevenue } from "@/lib/inteligencia/types";
import type { Filters, Tab } from "@/components/inteligencia/IntelligenceDashboard";
import { Bar, catLabel, change, COLORS, dateBR, Delta, DeltaPill, EASE, Empty, ErrorBox, int, Kpi, Loading, money, moneyFull, Notice, Panel, pct, Seg, shortDate, useJson } from "@/components/inteligencia/kit";

type Filtered = { groups: number; need: number; transferQty: number; buyQty: number; buyValue: number; noSalesGroups: number };
type NeedResponse = { summary: ReplenishSummary; filtered: Filtered };

const REGION_NAME: Record<string, string> = { GO: "Goiás", DF: "Distrito Federal", TO: "Tocantins", Outros: "Outras" };

export function OverviewTab({ filters, onOpenStore, onGo }: { filters: Filters; onOpenStore: (store: number) => void; onGo: (tab: Tab) => void }) {
  const region = filters.region === "Todas" ? "" : filters.region;
  const { data, error, loading } = useJson<OverviewReport>(`/api/inteligencia/visao-geral?${filters.query}&regiao=${region}`);
  const needs = useJson<NeedResponse>(`/api/inteligencia/reposicao?${filters.query}&meta=4&minimo=2&regiao=${filters.region}&categorias=${encodeURIComponent("ARMACAO,OCULOS SOLAR")}&pagina=1&tamanho=5`);

  if (error) return <ErrorBox message={error} />;
  if (!data) return <Loading text="Montando o raio X da rede…" />;

  const a = data.totals.a;
  const b = data.totals.b;
  const spark = data.daily.map((d) => d.a);

  return (
    <div className={`space-y-5 transition-opacity duration-300 ${loading ? "opacity-60" : ""}`}>
      {!data.data.complete && (
        <Notice tone="warn">
          Faltam {data.data.missing + data.data.missingCmp} dia(s) de vendas sincronizados nesses períodos{data.data.firstDay && ` (histórico desde ${dateBR(data.data.firstDay)})`}. Os números podem estar incompletos.
        </Notice>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi icon={Receipt} tone="blue" label="Faturamento bruto" value={a.gross} previous={b.gross} format={money} sub={<span>antes das devoluções · antes {money(b.gross)}</span>} delay={0} />
        <Kpi
          icon={Undo2}
          tone="orange"
          label="Devoluções"
          value={a.returns}
          previous={b.returns}
          lowerIsBetter
          format={money}
          sub={<span>{pct(a.gross ? a.returns / a.gross : 0)} do bruto · antes {money(b.returns)}</span>}
          delay={0.03}
        />
        <Kpi icon={BadgeDollarSign} label="Faturamento líquido" value={a.revenue} previous={b.revenue} format={money} spark={spark} sub={<span>bruto − devoluções · antes {money(b.revenue)}</span>} delay={0.05} />
        <Kpi icon={ShoppingBag} tone="lime" label="Vendas (pedidos)" value={a.orders} previous={b.orders} format={int} sub={<span>antes {int(b.orders)}</span>} delay={0.05} />
        <Kpi icon={Tags} tone="orange" label="Ticket médio" value={a.ticket} previous={b.ticket} format={money} sub={<span>antes {money(b.ticket)}</span>} delay={0.1} />
        <Kpi icon={Glasses} tone="blue" label="Peças vendidas" value={a.pieces} previous={b.pieces} format={int} sub={<span>sem serviços</span>} delay={0.15} />
        <Kpi icon={Users} tone="lime" label="Clientes atendidos" value={a.customers} previous={b.customers} format={int} sub={<span>antes {int(b.customers)}</span>} delay={0.2} />
        <Kpi
          icon={Boxes}
          tone="orange"
          label="Estoque nas lojas"
          value={data.stock.value}
          format={money}
          sub={<span>{int(data.stock.pieces)} peças · {pct(data.stock.value ? data.stock.idleValue / data.stock.value : 0)} parado</span>}
          delay={0.25}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <DailyChart data={data} />
        <Regions data={data} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2 2xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Ranking stores={data.stores} onOpenStore={onOpenStore} onGo={onGo} />
        <Movers stores={data.stores} onOpenStore={onOpenStore} />
        <Attention data={data} needs={needs.data?.filtered ?? null} onOpenStore={onOpenStore} onGo={onGo} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Mix title="Faturamento por categoria" subtitle="Quanto cada categoria vendeu e como variou contra a comparação." icon={Glasses} slices={data.categories} label={catLabel} delay={0.1} />
        <Mix title="Formas de pagamento" subtitle="Como os clientes pagaram no período." icon={CreditCard} tone="lime" slices={data.payments} label={(s) => s} delay={0.15} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function DailyChart({ data }: { data: OverviewReport }) {
  const id = useId().replace(/:/g, "");
  const [mode, setMode] = useState<"dia" | "acumulado">("dia");
  const points = useMemo(() => {
    const sumA = data.daily.map((_, i) => data.daily.slice(0, i + 1).reduce((t, d) => t + d.a, 0));
    const sumB = data.daily.map((_, i) => data.daily.slice(0, i + 1).reduce((t, d) => t + (d.b ?? 0), 0));
    return data.daily.map((d, i) => ({ ...d, label: shortDate(d.day), va: mode === "dia" ? d.a : sumA[i], vb: d.b === null ? null : mode === "dia" ? d.b : sumB[i] }));
  }, [data.daily, mode]);
  const diff = data.totals.a.revenue - data.totals.b.revenue;
  const best = data.daily.reduce((m, d) => (d.a > m.a ? d : m), data.daily[0]);
  return (
    <Panel
      icon={ChartNoAxesCombined}
      title="Faturamento dia a dia"
      subtitle={`Período atual contra ${dateBR(data.cmpFrom)} a ${dateBR(data.cmpTo)} (mesma posição de dia).`}
      actions={<Seg size="sm" value={mode} onChange={setMode} options={[{ value: "dia", label: "Por dia" }, { value: "acumulado", label: "Acumulado" }]} />}
      bodyClass="px-2 pb-4 sm:px-4"
      delay={0.1}
    >
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2 px-2 pb-3 sm:px-2">
        <div>
          <p className="text-[11px] font-medium text-slate-400">Total no período</p>
          <p className="text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">{moneyFull(data.totals.a.revenue)}</p>
        </div>
        <div className="pb-1">
          <Delta value={diff} money ratio={change(data.totals.a.revenue, data.totals.b.revenue)} className="text-sm" />
        </div>
        {best && (
          <div className="pb-1 text-xs text-slate-500">
            Melhor dia: <b className="font-semibold text-slate-800">{dateBR(best.day)}</b> com {money(best.a)}
          </div>
        )}
        <div className="ml-auto flex items-center gap-4 pb-1 text-xs text-slate-500">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[4px]" style={{ background: COLORS.brand2 }} />
            Período atual
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full border-t-2 border-dashed border-slate-400" />
            Comparação
          </span>
        </div>
      </div>
      <div className="h-[260px] w-full sm:h-[300px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={COLORS.brand2} stopOpacity={0.28} />
                <stop offset="100%" stopColor={COLORS.brand2} stopOpacity={0.01} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="rgba(15,23,42,0.06)" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#94a3b8" }} minTickGap={24} />
            <YAxis tickLine={false} axisLine={false} width={64} tick={{ fontSize: 11, fill: "#94a3b8" }} tickFormatter={(v: number) => money(v).replace("R$ ", "")} />
            <Tooltip cursor={{ stroke: "#94a3b8", strokeDasharray: "3 3" }} content={<DayTip />} />
            <Line type="monotone" dataKey="vb" name="Comparação" stroke="#94a3b8" strokeWidth={2} strokeDasharray="5 5" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "#fff" }} animationDuration={1100} />
            <Area type="monotone" dataKey="va" name="Período atual" stroke={COLORS.brand2} strokeWidth={2.5} fill={`url(#${id})`} activeDot={{ r: 5, strokeWidth: 2, stroke: "#fff", fill: COLORS.brand2 }} animationDuration={1300} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}

type TipPayload = { payload: { day: string; dayCmp: string | null; va: number; vb: number | null } };
function DayTip({ active, payload }: { active?: boolean; payload?: TipPayload[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  const ratio = p.vb ? change(p.va, p.vb) : null;
  return (
    <div className="min-w-[200px] rounded-2xl border border-white/60 bg-white/90 px-3.5 py-3 text-xs shadow-[0_16px_40px_-12px_rgba(5,22,71,0.35)]">
      <div className="flex items-center justify-between gap-4">
        <span className="flex items-center gap-2 text-slate-500">
          <span className="h-2 w-2 rounded-full" style={{ background: COLORS.brand2 }} />
          {dateBR(p.day)}
        </span>
        <b className="tabular-nums text-slate-900">{moneyFull(p.va)}</b>
      </div>
      {p.dayCmp && p.vb !== null && (
        <div className="mt-1 flex items-center justify-between gap-4">
          <span className="flex items-center gap-2 text-slate-500">
            <span className="h-2 w-2 rounded-full bg-slate-400" />
            {dateBR(p.dayCmp)}
          </span>
          <span className="tabular-nums text-slate-700">{moneyFull(p.vb)}</span>
        </div>
      )}
      {ratio !== null && <div className="mt-2 border-t border-slate-100 pt-2 text-right font-semibold" style={{ color: ratio < 0 ? "#c85a22" : COLORS.up }}>{pct(ratio, true)}</div>}
    </div>
  );
}

function Regions({ data }: { data: OverviewReport }) {
  const total = data.regions.reduce((s, r) => s + r.a, 0);
  return (
    <Panel icon={MapPinned} tone="lime" title="Regiões" subtitle="Participação de cada região no faturamento bruto do período." bodyClass="space-y-3 px-4 pb-5 sm:px-6" delay={0.15}>
      {data.regions.length === 0 && <Empty icon={MapPinned} title="Sem vendas no período" />}
      {data.regions.map((r, i) => (
        <motion.div key={r.key} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.5, delay: 0.2 + i * 0.08, ease: EASE }} className="rounded-2xl border border-slate-100 bg-gradient-to-br from-slate-50/80 to-white p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-slate-900">{REGION_NAME[r.key] ?? r.key}</p>
              <p className="text-[11px] text-slate-500">{pct(total ? r.a / total : 0)} da rede</p>
            </div>
            <div className="text-right">
              <p className="text-base font-semibold tabular-nums text-slate-900">{money(r.a)}</p>
              <DeltaPill value={r.a} previous={r.b} />
            </div>
          </div>
          <div className="mt-3">
            <Bar value={r.a} max={total} color={i === 0 ? COLORS.brand2 : i === 1 ? "#4f6bd8" : "#9aa9e3"} delay={0.3 + i * 0.08} />
          </div>
        </motion.div>
      ))}
    </Panel>
  );
}

function Ranking({ stores, onOpenStore, onGo }: { stores: StoreRevenue[]; onOpenStore: (s: number) => void; onGo: (t: Tab) => void }) {
  const top = useMemo(() => [...stores].sort((x, y) => y.revenue - x.revenue).slice(0, 10), [stores]);
  const max = top[0]?.revenue ?? 1;
  return (
    <Panel
      icon={Trophy}
      tone="lime"
      title="Ranking das lojas"
      subtitle="As 10 que mais faturaram no período. Toque para ver os motivos."
      actions={
        <button type="button" onClick={() => onGo("faturamento")} className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#002187] hover:underline">
          Todas <ArrowRight className="h-3.5 w-3.5" />
        </button>
      }
      bodyClass="px-2 pb-3 sm:px-3"
      delay={0.2}
    >
      <ol>
        {top.map((s, i) => (
          <li key={s.code}>
            <button type="button" onClick={() => onOpenStore(s.code)} className="group grid w-full cursor-pointer grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-2 py-2 text-left transition hover:bg-slate-50">
              <span className={`grid h-7 w-7 place-items-center rounded-lg text-xs font-bold ${i === 0 ? "bg-[#C4D600] text-[#051647]" : i < 3 ? "bg-[#051647] text-white" : "bg-slate-100 text-slate-500"}`}>{i + 1}</span>
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="truncate font-semibold text-slate-800">
                    {s.label}
                    {s.sub && <span className="ml-1.5 font-normal text-slate-400">{s.sub}</span>}
                  </span>
                </div>
                <div className="mt-1.5">
                  <Bar value={s.revenue} max={max} className="h-1.5" color={i === 0 ? COLORS.brand2 : "#5b74d6"} delay={0.25 + i * 0.04} />
                </div>
              </div>
              <div className="text-right">
                <div className="text-[13px] font-semibold tabular-nums text-slate-900">{money(s.revenue)}</div>
                <div className="text-[11px]">
                  <Delta value={s.diff} ratio={undefined} money className="text-[11px]" />
                </div>
              </div>
            </button>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function Movers({ stores, onOpenStore }: { stores: StoreRevenue[]; onOpenStore: (s: number) => void }) {
  const drops = stores.filter((s) => s.diff < 0).sort((x, y) => x.diff - y.diff).slice(0, 5);
  const rises = stores.filter((s) => s.diff > 0).sort((x, y) => y.diff - x.diff).slice(0, 5);
  const totalDrop = stores.filter((s) => s.diff < 0).reduce((t, s) => t + s.diff, 0);
  const totalRise = stores.filter((s) => s.diff > 0).reduce((t, s) => t + s.diff, 0);
  return (
    <Panel icon={ArrowLeftRight} tone="orange" title="Quem caiu e quem cresceu" subtitle="Valor contra a comparação e a parte de cada loja no total de quedas ou de crescimentos." bodyClass="space-y-4 px-2 pb-4 sm:px-3" delay={0.25}>
      <div>
        <p className="mb-1 flex items-center gap-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-[#c85a22]">
          <ArrowDownRight className="h-3.5 w-3.5" /> Maiores quedas · {money(-totalDrop)}
        </p>
        <MoverList items={drops} total={totalDrop} onOpenStore={onOpenStore} />
      </div>
      <div className="mx-2 border-t border-dashed border-slate-200" />
      <div>
        <p className="mb-1 flex items-center gap-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-intel-up">
          <ArrowUpRight className="h-3.5 w-3.5" /> Maiores altas · {money(totalRise)}
        </p>
        <MoverList items={rises} total={totalRise} onOpenStore={onOpenStore} />
      </div>
    </Panel>
  );
}

function MoverList({ items, total, onOpenStore }: { items: StoreRevenue[]; total: number; onOpenStore: (s: number) => void }) {
  return (
    <ul className="space-y-1">
      {items.map((s) => (
        <li key={s.code}>
          <button type="button" onClick={() => onOpenStore(s.code)} className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-2 py-1.5 text-left transition hover:bg-slate-50">
            <span className="min-w-0 truncate text-[13px] font-medium text-slate-800">
              {s.label}
              {s.sub && <span className="ml-1 text-slate-400">{s.sub}</span>}
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <Delta value={s.diff} money className="text-xs" />
              <span className="w-11 text-right text-[11px] tabular-nums text-slate-400">{pct(total ? s.diff / total : null)}</span>
            </span>
          </button>
        </li>
      ))}
      {items.length === 0 && <li className="px-2 py-2 text-xs text-slate-400">Nenhuma loja.</li>}
    </ul>
  );
}

type Alert = { icon: LucideIcon; tone: "rose" | "amber" | "blue" | "lime"; title: string; text: string; action?: { label: string; run: () => void } };

function Attention({ data, needs, onOpenStore, onGo }: { data: OverviewReport; needs: Filtered | null; onOpenStore: (s: number) => void; onGo: (t: Tab) => void }) {
  const alerts: Alert[] = [];
  const a = data.totals.a;
  const b = data.totals.b;
  const ratio = change(a.revenue, b.revenue);
  if (ratio !== null) {
    const volume = change(a.orders, b.orders);
    const ticket = change(a.ticket, b.ticket);
    alerts.push({
      icon: ratio < 0 ? AlertTriangle : Sparkles,
      tone: ratio < 0 ? "rose" : "lime",
      title: `Rede ${ratio < 0 ? "caiu" : "cresceu"} ${pct(Math.abs(ratio))}`,
      text: `${ratio < 0 ? "Perda" : "Ganho"} de ${money(Math.abs(a.revenue - b.revenue))}. Pedidos ${pct(volume, true)} e ticket médio ${pct(ticket, true)}.`,
    });
  }
  const worst = [...data.stores].sort((x, y) => x.diff - y.diff)[0];
  if (worst && worst.diff < 0)
    alerts.push({
      icon: Store,
      tone: "rose",
      title: `${worst.label} é a maior queda`,
      text: `Perdeu ${money(-worst.diff)} (${pct(worst.pct, true)}), ${pct(worst.dropShare)} de todas as quedas da rede.`,
      action: { label: "Ver motivos", run: () => onOpenStore(worst.code) },
    });
  if (data.stock.idleValue > 0)
    alerts.push({
      icon: PackageX,
      tone: "amber",
      title: `${money(data.stock.idleValue)} em estoque parado`,
      text: `${int(data.stock.idlePieces)} peças sem nenhuma venda na própria loja no período${data.stock.storesWithoutSales ? `; ${data.stock.storesWithoutSales} loja(s) com estoque e nenhuma venda` : ""}.`,
      action: { label: "Ver estoque", run: () => onGo("estoque") },
    });
  if (needs && needs.groups > 0)
    alerts.push({
      icon: ArrowLeftRight,
      tone: "blue",
      title: `${int(needs.groups)} marcas abaixo de 4 meses`,
      text: `Armações e solares: ${int(needs.transferQty)} peças dá para remanejar entre lojas e ${int(needs.buyQty)} precisam de compra (${money(needs.buyValue)} a preço de venda).`,
      action: { label: "Ver reposição", run: () => onGo("reposicao") },
    });
  const returns = a.gross ? a.returns / a.gross : 0;
  if (returns >= 0.05)
    alerts.push({ icon: Receipt, tone: "amber", title: `Devoluções em ${pct(returns)}`, text: `${money(a.returns)} devolvidos no período (antes ${money(b.returns)}).` });

  const toneClass = { rose: "bg-rose-500/10 text-rose-600", amber: "bg-amber-500/10 text-amber-600", blue: "bg-[#002187]/10 text-[#002187]", lime: "bg-[#C4D600]/25 text-[#5b6400]" };
  return (
    <Panel icon={AlertTriangle} tone="rose" title="Atenção agora" subtitle="O que os números do período pedem de ação." bodyClass="space-y-2.5 px-4 pb-5 sm:px-5" className="lg:col-span-2 2xl:col-span-1" delay={0.3}>
      {alerts.map((al, i) => (
        <motion.div key={al.title} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, delay: 0.3 + i * 0.07, ease: EASE }} className="flex items-start gap-3 rounded-2xl border border-slate-100 bg-slate-50/60 p-3">
          <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-[10px] ${toneClass[al.tone]}`}>
            <al.icon className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-slate-900">{al.title}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{al.text}</p>
            {al.action && (
              <button type="button" onClick={al.action.run} className="mt-1.5 inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#002187] hover:underline">
                {al.action.label} <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </div>
        </motion.div>
      ))}
      {alerts.length === 0 && <Empty icon={Sparkles} title="Nada fora do normal" text="Sem quedas, estoque parado ou falta de produto neste período." />}
    </Panel>
  );
}

function Mix({ title, subtitle, icon, tone = "blue", slices, label, delay }: { title: string; subtitle: string; icon: LucideIcon; tone?: "blue" | "lime"; slices: Slice[]; label: (k: string) => string; delay: number }) {
  const total = slices.reduce((s, x) => s + Math.max(0, x.a), 0);
  const max = Math.max(1, ...slices.map((s) => s.a));
  return (
    <Panel icon={icon} tone={tone} title={title} subtitle={subtitle} bodyClass="space-y-3 px-4 pb-5 sm:px-6" delay={delay}>
      {slices.slice(0, 8).map((s, i) => (
        <div key={s.key}>
          <div className="mb-1 flex items-center justify-between gap-3 text-[13px]">
            <span className="truncate font-medium text-slate-800">{label(s.key)}</span>
            <span className="flex shrink-0 items-center gap-2.5">
              <span className="font-semibold tabular-nums text-slate-900">{money(s.a)}</span>
              <span className="w-10 text-right text-[11px] tabular-nums text-slate-400">{pct(total ? s.a / total : 0)}</span>
              <span className="w-[72px] text-right">
                <DeltaPill value={s.a} previous={s.b} />
              </span>
            </span>
          </div>
          <Bar value={s.a} max={max} className="h-2" color={tone === "lime" ? (i === 0 ? "#9aa800" : "#c5cf5a") : i === 0 ? COLORS.brand2 : "#6f86df"} delay={delay + i * 0.05} />
        </div>
      ))}
    </Panel>
  );
}
