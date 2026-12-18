"use client";

import { useMemo, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { AlertTriangle, BadgeDollarSign, CircleHelp, CreditCard, Glasses, Lightbulb, Repeat2, ScanEye, ShoppingBag, Store, Tags, Target, TrendingUp, Undo2, UserRound, Users, Zap, type LucideIcon } from "lucide-react";
import type { BrandFactor, FactorReport, Insight, InsightArea, Pair, ProfileFactor, RevenueReport } from "@/lib/inteligencia/types";
import type { Filters } from "@/components/inteligencia/IntelligenceDashboard";
import { StoreGapsCard } from "@/components/inteligencia/GapsTab";
import { FilterSelect } from "@/components/dashboard/DashboardKit";
import { Bar, catLabel, change, COLORS, dateBR, dec, Delta, DeltaPill, Diverging, EASE, ErrorBox, int, Kpi, Loading, money, Notice, Panel, pct, Seg, th, useJson } from "@/components/inteligencia/kit";

/** Perguntas 2 e 3: fatores que podem explicar a queda ou o crescimento de uma loja. */
export function FactorsTab({ filters, store, onStore }: { filters: Filters; store: number | null; onStore: (s: number) => void }) {
  const list = useJson<RevenueReport>(`/api/inteligencia/faturamento?${filters.query}`);
  const stores = useMemo(() => (list.data?.stores ?? []).filter((s) => filters.region === "Todas" || s.region === filters.region), [list.data, filters.region]);
  // Sem loja escolhida: a de maior queda (a lista já vem da maior perda para o maior ganho).
  const selected = store && stores.some((s) => s.code === store) ? store : (stores[0]?.code ?? null);
  const report = useJson<FactorReport>(selected ? `/api/inteligencia/fatores?${filters.query}&loja=${selected}` : null);
  const options = useMemo(
    () =>
      [...stores.filter((s) => s.diff < 0), ...stores.filter((s) => s.diff >= 0).sort((a, b) => b.diff - a.diff)].map((s) => ({
        value: String(s.code),
        label: `${s.label}${s.sub ? ` ${s.sub}` : ""} · ${s.diff < 0 ? "−" : "+"}${money(Math.abs(s.diff))} (${pct(s.pct, true)})`,
      })),
    [stores],
  );

  if (list.error) return <ErrorBox message={list.error} />;
  if (!list.data) return <Loading text="Carregando lojas…" />;

  const r = report.data && report.data.store.code === selected ? report.data : null;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <FilterSelect icon={Store} label="Loja" allLabel="Loja com a maior queda" value={selected ? String(selected) : ""} options={options} onChange={(v) => v && onStore(Number(v))} />
        {report.loading && (
          <span className="flex items-center gap-2 text-xs text-slate-500">
            <ScanEye className="h-4 w-4 animate-pulse text-[#002187]" /> Analisando a loja…
          </span>
        )}
      </div>

      {report.error && <ErrorBox message={report.error} />}
      {!r && !report.error && <Loading text="Analisando os fatores da loja…" />}
      {r && <Factors key={`${r.store.code}-${r.from}-${r.to}-${r.cmpFrom}`} r={r} filters={filters} />}
    </div>
  );
}

const INSIGHT: Record<Insight["kind"], { icon: LucideIcon; color: string; bg: string; label: string }> = {
  fator: { icon: Zap, color: "text-[#002187]", bg: "bg-[#002187]/10", label: "Fator" },
  oportunidade: { icon: Lightbulb, color: "text-[#5b6400]", bg: "bg-[#C4D600]/25", label: "Oportunidade" },
  alerta: { icon: AlertTriangle, color: "text-[#c2561f]", bg: "bg-[#F7915E]/15", label: "Atenção" },
  "sem-dados": { icon: CircleHelp, color: "text-slate-500", bg: "bg-slate-100", label: "Sem dados suficientes" },
};

function InsightList({ items, className = "" }: { items: Insight[]; className?: string }) {
  if (!items.length) return null;
  return (
    <ul className={`relative grid gap-2 lg:grid-cols-2 ${className}`}>
      {items.map((ins, n) => {
        const s = INSIGHT[ins.kind];
        return (
          <motion.li key={n} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.4, delay: 0.1 + n * 0.05, ease: EASE }} className="flex items-start gap-3 rounded-2xl border border-slate-100 bg-slate-50/70 px-3.5 py-3 text-[13px] leading-relaxed text-slate-700">
            <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${s.bg} ${s.color}`}>
              <s.icon className="h-4 w-4" />
            </span>
            <div className="min-w-0 break-words">
              <span className={`mr-1.5 text-[10px] font-bold uppercase tracking-wider ${s.color}`}>{s.label}</span>
              {ins.text}
            </div>
          </motion.li>
        );
      })}
    </ul>
  );
}

type SectionKey = Exclude<InsightArea, "geral"> | "gap";
const SECTIONS: { value: SectionKey; label: string; icon: LucideIcon }[] = [
  { value: "venda", label: "Venda", icon: ShoppingBag },
  { value: "relacionamento", label: "Relacionamento", icon: Users },
  { value: "estoque", label: "Produtos e estoque", icon: Glasses },
  { value: "devolucao", label: "Devolução", icon: Undo2 },
  { value: "gap", label: "Gaps", icon: Target },
];

/** Bloco de um assunto: a leitura automática dele e, embaixo, os números que a sustentam. */
function Section({ area, r, children }: { area: SectionKey; r: FactorReport; children: ReactNode }) {
  const { label, icon: Icon } = SECTIONS.find((x) => x.value === area)!;
  return (
    <section className="space-y-4 pt-2">
      <h3 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-slate-900">
        <Icon className="h-5 w-5 text-[#002187]" />
        {label}
      </h3>
      <InsightList items={r.insights.filter((i) => i.area === area)} />
      {children}
    </section>
  );
}

function Factors({ r, filters }: { r: FactorReport; filters: Filters }) {
  const [section, setSection] = useState<SectionKey | "todos">("todos");
  const show = (value: SectionKey) => section === "todos" || section === value;
  const diff = r.revenue.a - r.revenue.b;
  const isDrop = r.trend === "queda";
  const question = isDrop ? "Quais fatores podem explicar a queda?" : r.trend === "crescimento" ? "Quais fatores podem explicar o crescimento?" : "Faturamento estável";
  const effectMax = Math.max(Math.abs(r.volumeEffect), Math.abs(r.ticketEffect), 1);

  return (
    <div className="space-y-5">
      {!r.data.complete && <Notice tone="warn">Há dias ainda sincronizando nesses períodos: os números podem mudar.</Notice>}

      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55, ease: EASE }}
        className="relative overflow-hidden rounded-[22px] border border-slate-200/70 bg-white p-5 shadow-[0_12px_32px_-16px_rgba(5,22,71,0.12)] sm:p-6"
      >
        <div className={`pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full blur-3xl ${isDrop ? "bg-[#F7915E]/15" : "bg-[#C4D600]/20"}`} />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${isDrop ? "bg-[#F7915E]/15 text-[#b8501c]" : "bg-[#C4D600]/25 text-[#5b6400]"}`}>
              {isDrop ? <AlertTriangle className="h-3.5 w-3.5" /> : <TrendingUp className="h-3.5 w-3.5" />}
              {question}
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
              {r.store.label}
              {r.store.sub && <span className="ml-2 text-base font-normal text-slate-400">{r.store.sub}</span>}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {dateBR(r.from)} a {dateBR(r.to)} vs {dateBR(r.cmpFrom)} a {dateBR(r.cmpTo)}
            </p>
          </div>
          <div className="text-right">
            <div className="text-3xl font-semibold tracking-tight tabular-nums text-slate-900">{money(r.revenue.a)}</div>
            <Delta value={diff} money ratio={change(r.revenue.a, r.revenue.b)} className="text-sm" />
          </div>
        </div>

        <InsightList items={r.insights.filter((i) => i.area === "geral")} className="mt-5" />
      </motion.section>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Compare icon={BadgeDollarSign} label="Faturamento" pair={r.revenue} format={money} delay={0} />
        <Compare icon={ShoppingBag} tone="lime" label="Vendas (pedidos)" pair={r.orders} format={int} delay={0.04} />
        <Compare icon={Tags} tone="orange" label="Ticket médio" pair={r.ticket} format={money} delay={0.08} />
        <Compare icon={Users} label="Clientes atendidos" pair={r.customers} format={int} delay={0.12} />
        <Compare icon={Glasses} tone="lime" label="Peças vendidas" pair={r.qty} format={int} delay={0.16} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs font-semibold text-slate-500">Ver fatores de</span>
        <Seg size="sm" value={section} onChange={setSection} options={[{ value: "todos", label: "Todos" }, ...SECTIONS.map((x) => ({ value: x.value, label: x.label }))]} />
      </div>

      {show("venda") && (
        <Section area="venda" r={r}>
          <div className="grid gap-5 xl:grid-cols-2">
            <Panel icon={Zap} title="Volume × ticket médio" subtitle="Quanto da variação veio de vender mais ou menos vezes e quanto do valor de cada venda." bodyClass="space-y-5 px-4 pb-5 sm:px-6" delay={0.1}>
              <Effect label="Número de vendas" icon={ShoppingBag} value={r.volumeEffect} max={effectMax} />
              <Effect label="Ticket médio" icon={Tags} value={r.ticketEffect} max={effectMax} />
              <p className="text-[11px] leading-relaxed text-slate-400">Ticket = venda bruta ÷ pedidos. A soma dos dois efeitos dá a variação da venda bruta (antes das devoluções).</p>
            </Panel>

            <Panel icon={CreditCard} title="Forma de pagamento" subtitle="Clientes e faturamento por forma de pagamento." delay={0.15}>
              <Table
                head={["Perfil", "Clientes", "", "Faturamento", ""]}
                rows={r.payment.map((p) => [
                  p.profile,
                  <span key="c" className="text-slate-500">
                    {int(p.customers.b)} → <b className="font-semibold text-slate-900">{int(p.customers.a)}</b>
                  </span>,
                  <Delta key="d" value={p.customers.a - p.customers.b} className="text-xs" />,
                  money(p.revenue.a),
                  <Delta key="r" value={p.revenue.a - p.revenue.b} money ratio={change(p.revenue.a, p.revenue.b)} className="text-xs" />,
                ])}
              />
            </Panel>
          </div>
        </Section>
      )}

      {show("relacionamento") && (
        <Section area="relacionamento" r={r}>
          <Panel icon={Repeat2} tone="orange" title="Clientes novos × recorrentes" subtitle="Recorrente = comprou em qualquer loja nos 12 meses anteriores ao período." delay={0.1}>
            {r.profileHistoryOk ? <ProfileCards rows={r.newVsReturning} /> : <p className="px-6 pb-5 text-sm text-slate-500">Histórico insuficiente para esse período: são precisos 12 meses de vendas antes da comparação.</p>}
          </Panel>
        </Section>
      )}

      {show("estoque") && (
        <Section area="estoque" r={r}>
          <Panel icon={Glasses} tone="lime" title="Categorias" subtitle="Peças e faturamento por categoria nos dois períodos." delay={0.15}>
            <Table
              head={["Categoria", "Peças", "", "Faturamento", ""]}
              rows={r.categories.map((c) => [
                catLabel(c.category),
                <span key="q" className="text-slate-500">
                  {int(c.qty.b)} → <b className="font-semibold text-slate-900">{int(c.qty.a)}</b>
                </span>,
                <Delta key="d" value={c.qty.a - c.qty.b} className="text-xs" />,
                money(c.revenue.a),
                <Delta key="r" value={c.revenue.a - c.revenue.b} money ratio={change(c.revenue.a, c.revenue.b)} className="text-xs" />,
              ])}
            />
          </Panel>
          <BrandsCard r={r} isDrop={isDrop} />
          {r.substitutions.length > 0 && (
            <Panel icon={Repeat2} tone="orange" title="Substituição de marcas" subtitle="Na mesma categoria: marcas que perderam 3 p.p. ou mais de participação enquanto outras ganharam." bodyClass="grid gap-3 px-4 pb-5 sm:grid-cols-2 sm:px-6 xl:grid-cols-3" delay={0.1}>
              {r.substitutions.map((s) => (
                <div key={s.category} className="rounded-2xl border border-slate-100 bg-slate-50/60 p-4">
                  <div className="text-sm font-semibold text-slate-900">{catLabel(s.category)}</div>
                  <div className="mt-3 grid grid-cols-2 gap-4 text-xs">
                    <div>
                      <div className="mb-1.5 font-semibold text-[#c85a22]">Perderam espaço</div>
                      {s.lost.map((x) => (
                        <div key={x.brand} className="flex justify-between gap-2 py-0.5">
                          <span className="truncate text-slate-700">{x.brand}</span>
                          <span className="tabular-nums text-slate-500">{dec(x.pp)} p.p.</span>
                        </div>
                      ))}
                    </div>
                    <div>
                      <div className="mb-1.5 font-semibold text-intel-up">Ganharam espaço</div>
                      {s.gained.map((x) => (
                        <div key={x.brand} className="flex justify-between gap-2 py-0.5">
                          <span className="truncate text-slate-700">{x.brand}</span>
                          <span className="tabular-nums text-slate-500">+{dec(x.pp)} p.p.</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </Panel>
          )}
        </Section>
      )}

      {show("devolucao") && (
        <Section area="devolucao" r={r}>
          <ReturnsCard r={r} />
        </Section>
      )}

      {show("gap") && (
        <Section area="gap" r={r}>
          <StoreGapsCard filters={filters} store={r.store.code} />
        </Section>
      )}
    </div>
  );
}

function Compare({ icon, tone, label, pair, format, delay }: { icon: LucideIcon; tone?: "blue" | "lime" | "orange"; label: string; pair: Pair; format: (n: number) => string; delay: number }) {
  return <Kpi icon={icon} tone={tone} label={label} value={pair.a} previous={pair.b} format={format} sub={<span>antes {format(pair.b)}</span>} delay={delay} />;
}

function Effect({ label, icon: Icon, value, max }: { label: string; icon: LucideIcon; value: number; max: number }) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-[13px]">
        <span className="flex items-center gap-2 font-medium text-slate-800">
          <Icon className="h-4 w-4 text-slate-400" />
          {label}
        </span>
        <Delta value={value} money className="text-sm" />
      </div>
      <div className="rounded-full bg-slate-100 px-1 py-1">
        <Diverging value={value} max={max} className="h-3" />
      </div>
    </div>
  );
}

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto pb-2">
      <table className="w-full min-w-[440px] text-[13px]">
        <thead>
          <tr className="border-y border-slate-100 bg-slate-50/60 text-left">
            {head.map((h, i) => (
              <th key={i} className={`${th} ${i === 0 ? "pl-6" : "text-right"} ${i === head.length - 1 ? "pr-6" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-slate-100 last:border-0">
              {row.map((cell, j) => (
                <td key={j} className={`py-2.5 ${j === 0 ? "pl-6 pr-3 font-medium text-slate-800" : "px-3 text-right"} ${j === row.length - 1 ? "pr-6" : ""}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProfileCards({ rows }: { rows: ProfileFactor[] }) {
  const max = Math.max(1, ...rows.flatMap((p) => [p.revenue.a, p.revenue.b]));
  return (
    <div className="grid gap-3 px-4 pb-5 sm:grid-cols-2 sm:px-6">
      {rows.map((p, i) => (
        <div key={p.profile} className="rounded-2xl border border-slate-100 bg-slate-50/60 p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              {i === 0 ? <UserRound className="h-4 w-4 text-[#002187]" /> : <Repeat2 className="h-4 w-4 text-[#9aa800]" />}
              {p.profile}
            </span>
            <DeltaPill value={p.revenue.a} previous={p.revenue.b} />
          </div>
          <p className="mt-2 text-xl font-semibold tabular-nums text-slate-900">{money(p.revenue.a)}</p>
          <p className="text-xs text-slate-500">
            {int(p.customers.a)} clientes (antes {int(p.customers.b)})
          </p>
          <div className="mt-3 space-y-1.5">
            <Bar value={p.revenue.a} max={max} color={COLORS.brand2} />
            <Bar value={p.revenue.b} max={max} color={COLORS.muted} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Por que os clientes devolveram: motivo informado na nota de devolução do VMSet, do que mais pesou ao que menos. */
function ReturnsCard({ r }: { r: FactorReport }) {
  const { value, orders, rate, reasons, comparable } = r.returns;
  const max = Math.max(1, ...reasons.map((x) => x.value.a));
  return (
    <Panel icon={Undo2} tone="orange" title="Por que houve devoluções" subtitle="Motivo informado pela loja na nota de devolução do VMSet. O percentual do topo é sobre a venda bruta do período." delay={0.1}>
      {reasons.length === 0 ? (
        <p className="px-6 pb-5 text-sm text-slate-500">Nenhuma devolução no período.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2 px-4 pb-4 sm:px-6">
            <p className="text-sm text-slate-500">
              <span className="mr-1.5 text-2xl font-semibold tabular-nums text-[#b8501c]">{pct(rate.a)}</span>
              das vendas devolvidas <span className="text-xs text-slate-400">(antes {pct(rate.b)})</span>
            </p>
            <p className="text-sm text-slate-500">
              <b className="font-semibold tabular-nums text-slate-900">{money(value.a)}</b> em {int(orders.a)} {orders.a === 1 ? "pedido" : "pedidos"}{" "}
              <span className="text-xs text-slate-400">
                (antes {money(value.b)} em {int(orders.b)})
              </span>
            </p>
          </div>
          <div className="overflow-x-auto pb-2">
            <table className="w-full min-w-[680px] text-[13px]">
              <thead>
                <tr className="border-y border-slate-100 bg-slate-50/60 text-left">
                  <th className={`${th} pl-6`}>Motivo</th>
                  <th className={`${th} w-[24%]`}>Peso no total</th>
                  <th className={`${th} text-right`}>Valor devolvido</th>
                  <th className={`${th} text-right`}>Pedidos</th>
                  <th className={`${th} pr-6 text-right`}>Mais devolvido</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {reasons.map((x) => (
                  <tr key={x.reason} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                    <td className="py-2.5 pl-6 pr-3 font-semibold text-slate-900">{x.reason}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <Bar value={x.value.a} max={max} color="#F7915E" />
                        <span className="w-10 shrink-0 text-right text-xs font-semibold text-slate-700">{pct(value.a > 0 ? x.value.a / value.a : 0)}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <span className="font-semibold text-slate-900">{money(x.value.a)}</span>
                      {comparable && <div className="text-[11px] text-slate-400">antes {money(x.value.b)}</div>}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-600">
                      {comparable && <>{int(x.orders.b)} → </>}<b className="font-semibold text-slate-900">{int(x.orders.a)}</b>
                    </td>
                    <td className="py-2.5 pl-3 pr-6 text-right text-slate-600">{x.topCategory ? catLabel(x.topCategory) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!comparable && <p className="px-4 pb-5 pt-2 text-[11px] leading-relaxed text-slate-400 sm:px-6">O VMSet só tem o motivo das devoluções a partir de fevereiro de 2026, por isso não há comparação motivo a motivo com o período anterior.</p>}
        </>
      )}
    </Panel>
  );
}

function coverText(b: BrandFactor) {
  if (b.coverDays === null) return b.stock > 0 ? "Sem venda: não calculável" : "Sem estoque e sem venda";
  return `${dec(b.coverDays / 30)} meses`;
}

function BrandsCard({ r, isDrop }: { r: FactorReport; isDrop: boolean }) {
  const [mode, setMode] = useState<"contribuicao" | "todas">("contribuicao");
  const [limit, setLimit] = useState(12);
  const brands = useMemo(() => {
    const list = mode === "contribuicao" ? r.brands.filter((b) => (isDrop ? b.revenue.a < b.revenue.b : b.revenue.a > b.revenue.b)) : [...r.brands];
    return isDrop ? list : [...list].reverse();
  }, [r.brands, mode, isDrop]);
  const max = Math.max(1, ...brands.slice(0, limit).map((b) => Math.abs(b.revenue.a - b.revenue.b)));
  return (
    <Panel
      icon={Tags}
      tone={isDrop ? "orange" : "lime"}
      title={isDrop ? "Marcas que mais contribuíram para a queda" : "Marcas que mais contribuíram para o crescimento"}
      subtitle={`Cobertura = estoque atual ÷ média de vendas do período, em meses${r.stockAsOf ? ` (estoque de ${new Date(r.stockAsOf).toLocaleDateString("pt-BR")})` : ""}. Participação = fatia da marca no faturamento de produtos da loja.`}
      actions={
        <Seg
          size="sm"
          value={mode}
          onChange={setMode}
          options={[
            { value: "contribuicao", label: isDrop ? "Só as que caíram" : "Só as que cresceram" },
            { value: "todas", label: "Todas" },
          ]}
        />
      }
      delay={0.1}
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-[13px]">
          <thead>
            <tr className="border-y border-slate-100 bg-slate-50/60 text-left">
              <th className={`${th} pl-6`}>Marca</th>
              <th className={`${th} text-right`}>Faturamento</th>
              <th className={`${th} w-[18%]`}>Variação</th>
              <th className={`${th} text-right`}>Peças</th>
              <th className={`${th} text-right`}>Participação</th>
              <th className={`${th} text-right`}>Estoque</th>
              <th className={`${th} pr-6 text-right`}>Cobertura</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {brands.slice(0, limit).map((b) => {
              const short = b.coverDays !== null && b.coverDays < 60;
              const d = b.revenue.a - b.revenue.b;
              return (
                <tr key={`${b.brand}|${b.category}`} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                  <td className="py-2.5 pl-6 pr-3">
                    <div className="font-semibold text-slate-900">{b.brand}</div>
                    <div className="text-[11px] text-slate-400">{catLabel(b.category)}</div>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <span className="font-semibold text-slate-900">{money(b.revenue.a)}</span>
                    <div className="text-[11px] text-slate-400">antes {money(b.revenue.b)}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="flex-1">
                        <Diverging value={d} max={max} className="h-2" />
                      </div>
                      <Delta value={d} money className="w-[84px] justify-end text-xs" />
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-600">
                    {int(b.qty.b)} → <b className="font-semibold text-slate-900">{int(b.qty.a)}</b>
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-600">
                    {pct(b.share.b)} → <b className="font-semibold text-slate-900">{pct(b.share.a)}</b>
                  </td>
                  <td className="px-3 py-2.5 text-right">{int(b.stock)}</td>
                  <td className="py-2.5 pl-3 pr-6 text-right">
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${short ? "bg-[#F7915E]/15 font-semibold text-[#b8501c]" : b.coverDays === null ? "text-slate-400" : "text-slate-700"}`}>
                      {short && <AlertTriangle className="h-3 w-3" />}
                      {coverText(b)}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {brands.length > limit && (
        <div className="border-t border-slate-100 px-6 py-3">
          <button type="button" onClick={() => setLimit(limit + 20)} className="cursor-pointer text-xs font-semibold text-[#002187] hover:underline">
            Mostrar mais ({brands.length - limit})
          </button>
        </div>
      )}
    </Panel>
  );
}
