"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowRight, Boxes, ChevronDown, ChevronRight, MapPin, PackageSearch, PackageX, ReceiptText, Repeat2, ShoppingBag, Store, Target, TrendingDown, Undo2, type LucideIcon } from "lucide-react";
import { GAP_AREA, GAP_TITLE, idleSteps, networkGaps, networkIdle, networkShortages, ratio, shortageSteps, type Gap, type GapArea, type GapKind, type GapReport, type Idle, type NetworkGap, type Shortage, type StoreGaps } from "@/lib/inteligencia/gaps";
import { EntityDialog } from "@/components/EntityDialog";
import type { Filters } from "@/components/inteligencia/IntelligenceDashboard";
import { Bar, catLabel, ErrorBox, IconChip, int, Loading, money, moneyFull, Notice, Panel, Seg, useJson } from "@/components/inteligencia/kit";

/* ---------- Vocabulário visual: o mesmo em todos os cartões, na lista e no modal ---------- */

type Tone = "blue" | "lime" | "orange" | "slate";
const AREA: Record<GapArea, { label: string; tone: Tone }> = {
  venda: { label: "Venda", tone: "blue" },
  relacionamento: { label: "Relacionamento", tone: "lime" },
  estoque: { label: "Estoque", tone: "slate" },
  devolucao: { label: "Devolução", tone: "orange" },
};

const share = (n: number) => `${(n * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;


/** Como ler os dois números de cada gap. */
const METRIC: Record<GapKind, { icon: LucideIcon; current: string; target: string; format: (n: number) => string; cause?: string }> = {
  ticket: { icon: ReceiptText, current: "Ticket médio", target: "Média global", format: moneyFull },
  volume: { icon: TrendingDown, current: "Vendas por mês", target: "Antes", format: int },
  recorrencia: { icon: Repeat2, current: "Clientes que voltam", target: "Média global", format: share },
  devolucao: { icon: Undo2, current: "Vendas devolvidas", target: "Média global", format: share, cause: "Principal motivo" },
  falta: { icon: PackageX, current: "Peças em falta", target: "Sobrando na região", format: int, cause: "Mais urgente" },
};

/** "Loja 17 · Setor Serra Dourada, Aparecida de Goiânia" vira nome e endereço, cada um na sua linha. */
function storeName(store: Pick<StoreGaps, "label" | "sub">) {
  const [name, ...place] = store.label.split(" · ");
  return { name, place: place.join(" · ") || store.sub };
}

function StoreLabel({ store }: { store: StoreGaps }) {
  const { name, place } = storeName(store);
  return (
    <span className="block min-w-0">
      <span className="block truncate text-[13px] font-semibold text-slate-900">{name}</span>
      {place && <span className="block truncate text-xs text-slate-500">{place}</span>}
    </span>
  );
}

function Figure({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-0 px-3.5 py-2.5">
      <dt className="truncate text-xs text-slate-500">{label}</dt>
      <dd className={`mt-0.5 truncate text-base font-semibold tabular-nums ${strong ? "text-[#b8501c]" : "text-slate-900"}`}>{value}</dd>
    </div>
  );
}

/** Dois números lado a lado: o da loja (em destaque) e a referência. */
function Figures({ items }: { items: [string, string][] }) {
  return (
    <dl className="grid grid-cols-2 divide-x divide-slate-200/70 rounded-xl border border-slate-200/70 bg-slate-50/70">
      {items.map(([label, value], i) => (
        <Figure key={label} label={label} value={value} strong={i === 0} />
      ))}
    </dl>
  );
}

function Cause({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-2 text-[13px] text-slate-500">
      {label}: <b className="font-semibold text-slate-900">{children}</b>
    </p>
  );
}

function Plan({ steps }: { steps: string[] }) {
  return (
    <div>
      <p className="text-[13px] font-semibold text-slate-900">Como resolver</p>
      <ol className="mt-2 space-y-2">
        {steps.map((step, i) => (
          <li key={step} className="flex items-start gap-2.5 text-[13px] leading-snug text-slate-700">
            <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#C4D600]/30 text-xs font-semibold tabular-nums text-[#051647]">{i + 1}</span>
            <span className="min-w-0 break-words">{step}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Amount({ value, suffix, large = false }: { value: number; suffix?: string; large?: boolean }) {
  return (
    <p className="whitespace-nowrap font-semibold tabular-nums text-slate-900">
      <span className={large ? "text-[28px] leading-none tracking-tight" : "text-lg"}>{money(value)}</span>
      {suffix && <span className="ml-1.5 text-xs font-medium text-slate-500">{suffix}</span>}
    </p>
  );
}

function Badge({ children }: { children: ReactNode }) {
  return <span className="inline-flex shrink-0 rounded-full bg-[#F7915E]/15 px-2 py-0.5 text-xs font-semibold text-[#b8501c]">{children}</span>;
}

/** Cartão padrão de um problema: título, valor, números, causa e plano, sempre na mesma ordem. */
function ProblemCard({ icon, tone, title, note, badge, value, suffix, figures, cause, steps }: { icon: LucideIcon; tone: Tone; title: string; note: string; badge?: string; value: number; suffix?: string; figures: [string, string][]; cause?: ReactNode; steps: string[] }) {
  return (
    <article className="flex min-w-0 flex-col gap-4 rounded-2xl border border-slate-200/70 bg-white p-4">
      <header className="flex items-start gap-3">
        <IconChip icon={icon} tone={tone} size="sm" />
        <div className="min-w-0 flex-1">
          <h4 className="text-[14px] font-semibold leading-snug text-slate-900">{title}</h4>
          <p className="text-xs text-slate-500">{note}</p>
        </div>
        {badge && <Badge>{badge}</Badge>}
      </header>
      <Amount value={value} suffix={suffix} large />
      <Figures items={figures} />
      {cause}
      <Plan steps={steps} />
    </article>
  );
}

function GapCard({ gap, main = false }: { gap: Gap; main?: boolean }) {
  const metric = METRIC[gap.kind];
  const area = AREA[GAP_AREA[gap.kind]];
  return (
    <ProblemCard
      icon={metric.icon}
      tone={area.tone}
      title={GAP_TITLE[gap.kind]}
      note={area.label}
      badge={main ? "Principal" : undefined}
      value={gap.value}
      suffix="por mês"
      figures={[[metric.current, metric.format(gap.current)], [metric.target, metric.format(gap.target)]]}
      cause={gap.cause && metric.cause ? <Cause label={metric.cause}>{gap.cause}</Cause> : undefined}
      steps={gap.steps}
    />
  );
}

const productName = (item: { brand: string; category: string }) => `${item.brand} · ${catLabel(item.category)}`;

function ShortageCard({ item }: { item: Shortage }) {
  return <ProblemCard icon={PackageX} tone="orange" title={productName(item)} note="O que mais falta" value={item.value} suffix="em venda por mês" figures={[["Peças em falta", int(item.missing)], ["Sobrando na região", int(item.transfer)]]} steps={shortageSteps(item)} />;
}

function IdleCard({ item }: { item: Idle }) {
  return <ProblemCard icon={Boxes} tone="slate" title={productName(item)} note="O que mais está parado, sem venda há 90 dias" value={item.value} suffix="a preço de venda" figures={[["Peças paradas", int(item.pieces)], ["Vendem em outra loja", int(item.elsewhere)]]} steps={idleSteps(item)} />;
}

function MoreButton({ open, onClick, total }: { open: boolean; onClick: () => void; total: number }) {
  return (
    <button type="button" onClick={onClick} aria-expanded={open} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold text-[#002187] transition-colors hover:bg-[#002187]/5">
      {open ? "Mostrar menos" : `Ver todas as ${total} lojas`}
      <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
    </button>
  );
}

/* ---------- Aba ---------- */

const TOP_STORES = 5;
const LIST_STORES = 12;

export function GapsTab({ filters, onOpenStore }: { filters: Filters; onOpenStore: (store: number) => void }) {
  const { data, error } = useJson<GapReport>(`/api/inteligencia/gaps?${filters.query}`);
  const [kind, setKind] = useState<GapKind | null>(null);
  const [openCode, setOpenCode] = useState<number | null>(null);
  const stores = useMemo(() => (data?.stores ?? []).filter((s) => filters.region === "Todas" || s.region === filters.region), [data, filters.region]);
  const network = useMemo(() => (data ? networkGaps(stores, data.refs) : []), [data, stores]);
  const shortage = useMemo(() => networkShortages(stores)[0] ?? null, [stores]);
  const idle = useMemo(() => networkIdle(stores)[0] ?? null, [stores]);

  if (error) return <ErrorBox message={error} />;
  if (!data) return <Loading text="Procurando os gaps de cada loja…" />;

  const selected = network.find((g) => g.kind === kind) ?? network[0];
  const opened = stores.find((s) => s.code === openCode);
  const scope = filters.region === "Todas" ? "global" : `de ${filters.region}`;
  return (
    <div className="space-y-5">
      {!data.data.complete && <Notice tone="warn">Há dias ainda sincronizando nesses períodos: os números podem mudar.</Notice>}

      <Panel icon={Target} tone="orange" title={`Principal gap ${scope}`} subtitle="Quanto dá para recuperar por mês em cada frente, da maior para a menor. Escolha uma para ver as lojas e o plano.">
        {selected ? (
          <>
            <div role="group" aria-label="Gaps" className="grid grid-cols-2 gap-2 px-4 pb-5 sm:px-6 lg:grid-cols-3 xl:grid-cols-5">
              {network.map((gap, i) => (
                <GapOption key={gap.kind} gap={gap} main={i === 0} total={stores.length} on={gap.kind === selected.kind} onClick={() => setKind(gap.kind)} />
              ))}
            </div>
            <NetworkDetail key={`${selected.kind}-${filters.region}`} gap={selected} total={stores.length} onStore={setOpenCode} />
          </>
        ) : (
          <p className="px-6 pb-5 text-sm text-slate-500">Nenhum gap relevante no período.</p>
        )}
      </Panel>

      <Panel icon={PackageSearch} title={`Principal gap de estoque ${scope}`} subtitle="Armações e óculos solares: a marca que mais falta e a que mais está parada." bodyClass="px-4 pb-5 sm:px-6" delay={0.05}>
        {shortage || idle ? (
          <div className="grid gap-4 lg:grid-cols-2">
            {shortage && <ShortageCard item={shortage} />}
            {idle && <IdleCard item={idle} />}
          </div>
        ) : (
          <p className="text-sm text-slate-500">Sem falta nem peça parada em armações e solares.</p>
        )}
      </Panel>

      <StoreRanking stores={stores} onStore={setOpenCode} />

      <p className="px-1 text-xs leading-relaxed text-slate-500">
        Valores estimados para 30 dias. A média global junta todas as lojas. Os gaps se sobrepõem em parte, por isso não devem ser somados. Loja com menos de 30 vendas no período só entra em vendas e estoque.
        {!data.profileOk && " O gap de clientes que voltam precisa de 12 meses de histórico antes do período e não foi calculado."}
      </p>

      {opened && (
        <StoreDialog
          store={opened}
          data={data}
          onClose={() => setOpenCode(null)}
          onDetails={() => {
            setOpenCode(null);
            onOpenStore(opened.code);
          }}
        />
      )}
    </div>
  );
}

function GapOption({ gap, main, total, on, onClick }: { gap: NetworkGap; main: boolean; total: number; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`flex min-w-0 cursor-pointer flex-col gap-3 rounded-2xl border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#002187]/40 ${on ? "border-[#002187] bg-[#002187]/[0.04] ring-1 ring-[#002187]" : "border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50/60"}`}
    >
      <span className="flex w-full items-center justify-between gap-2">
        <IconChip icon={METRIC[gap.kind].icon} tone={AREA[GAP_AREA[gap.kind]].tone} size="sm" />
        {main && <Badge>Principal</Badge>}
      </span>
      <span className="text-[13px] font-medium leading-snug text-slate-700">{GAP_TITLE[gap.kind]}</span>
      <span className="mt-auto block">
        <Amount value={gap.value} />
        <span className="block text-xs text-slate-500">
          por mês, em {gap.stores.length} de {total} lojas
        </span>
      </span>
    </button>
  );
}

function NetworkDetail({ gap, total, onStore }: { gap: NetworkGap; total: number; onStore: (code: number) => void }) {
  const [all, setAll] = useState(false);
  const metric = METRIC[gap.kind];
  const list = all ? gap.stores : gap.stores.slice(0, TOP_STORES);
  const max = gap.stores[0].gap.value;
  return (
    <div className="grid border-t border-slate-100 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:divide-x lg:divide-slate-100">
      <div className="space-y-4 px-4 py-5 sm:px-6">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{GAP_TITLE[gap.kind]}</h3>
          <p className="mt-0.5 text-[13px] text-slate-500">
            {gap.stores.length} de {total} lojas têm esse problema. Juntas, elas estão assim:
          </p>
        </div>
        <Figures items={[[metric.current, metric.format(gap.current)], [metric.target, metric.format(gap.target)]]} />
        {gap.cause && metric.cause && <Cause label={metric.cause}>{gap.cause}</Cause>}
        <Plan steps={gap.steps} />
      </div>
      <div className="min-w-0 border-t border-slate-100 py-5 lg:border-t-0">
        <div className="px-4 sm:px-6">
          <h3 className="text-base font-semibold text-slate-900">Lojas que mais pesam</h3>
          <p className="mt-0.5 text-[13px] text-slate-500">Clique na loja para ver os problemas e as soluções dela.</p>
        </div>
        <ol className="mt-2 px-2 sm:px-4">
          {list.map(({ store, gap: own }, i) => (
            <li key={store.code}>
              <button type="button" onClick={() => onStore(store.code)} className="group grid w-full cursor-pointer grid-cols-[1.25rem_minmax(0,1fr)_auto_1rem] items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#002187]/40">
                <span className="text-right text-[13px] font-semibold tabular-nums text-slate-400">{i + 1}</span>
                <span className="min-w-0">
                  <StoreLabel store={store} />
                  <span className="mt-1.5 block">
                    <Bar value={own.value} max={max} color="#F7915E" />
                  </span>
                </span>
                <span className="text-right">
                  <span className="block text-[13px] font-semibold tabular-nums text-slate-900">{money(own.value)}</span>
                  <span className="block text-xs tabular-nums text-slate-500">
                    {metric.format(own.current)}
                    {gap.kind === "falta" ? (Math.round(own.current) === 1 ? " peça" : " peças") : gap.kind === "volume" ? " vendas" : ""}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 text-slate-300 transition-colors group-hover:text-[#002187]" />
              </button>
            </li>
          ))}
        </ol>
        {gap.stores.length > TOP_STORES && (
          <div className="px-4 pt-1">
            <MoreButton open={all} onClick={() => setAll((v) => !v)} total={gap.stores.length} />
          </div>
        )}
      </div>
    </div>
  );
}

const COLUMNS = "md:grid-cols-[minmax(0,5fr)_minmax(0,5fr)_7rem_7rem_8rem_1rem]";

function StoreRanking({ stores, onStore }: { stores: StoreGaps[]; onStore: (code: number) => void }) {
  const [area, setArea] = useState<GapArea | "todas">("todas");
  const [all, setAll] = useState(false);
  const rows = useMemo(
    () =>
      stores
        .flatMap((store) => {
          const gap = store.gaps.find((g) => area === "todas" || GAP_AREA[g.kind] === area);
          return gap ? [{ store, gap }] : [];
        })
        .sort((a, b) => b.gap.value - a.gap.value),
    [stores, area],
  );
  const list = all ? rows : rows.slice(0, LIST_STORES);
  return (
    <Panel
      icon={Store}
      tone="lime"
      title="Principal gap de cada loja"
      subtitle="Da loja com mais a recuperar para a com menos. Clique para ver todos os problemas e as soluções."
      actions={<Seg size="sm" value={area} onChange={setArea} options={[{ value: "todas", label: "Todos" }, ...(Object.keys(AREA) as GapArea[]).map((value) => ({ value, label: AREA[value].label }))]} />}
      delay={0.1}
    >
      {rows.length === 0 ? (
        <p className="px-6 pb-5 text-sm text-slate-500">Nenhuma loja com esse tipo de gap.</p>
      ) : (
        <>
          <div aria-hidden className={`hidden gap-4 border-y border-slate-100 bg-slate-50/60 px-6 py-2 text-xs font-semibold text-slate-500 md:grid ${COLUMNS}`}>
            <span>Loja</span>
            <span>Principal gap</span>
            <span className="text-right">Na loja</span>
            <span className="text-right">Referência</span>
            <span className="text-right">Por mês</span>
            <span />
          </div>
          <ul className="divide-y divide-slate-100 border-t border-slate-100 md:border-t-0">
            {list.map(({ store, gap }) => {
              const metric = METRIC[gap.kind];
              return (
                <li key={store.code}>
                  <button type="button" onClick={() => onStore(store.code)} className={`group grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#002187]/40 sm:px-6 ${COLUMNS}`}>
                    <StoreLabel store={store} />
                    <span className="order-3 col-span-2 flex min-w-0 items-center gap-2.5 md:order-none md:col-span-1">
                      <IconChip icon={metric.icon} tone={AREA[GAP_AREA[gap.kind]].tone} size="sm" />
                      <span className="min-w-0 text-[13px] leading-snug text-slate-700">{GAP_TITLE[gap.kind]}</span>
                    </span>
                    <span className="hidden text-right text-[13px] tabular-nums text-slate-900 md:block">{metric.format(gap.current)}</span>
                    <span className="hidden text-right text-[13px] tabular-nums text-slate-500 md:block" title={metric.target}>{metric.format(gap.target)}</span>
                    <span className="text-right text-[14px] font-semibold tabular-nums text-slate-900">{money(gap.value)}</span>
                    <ChevronRight className="hidden h-4 w-4 text-slate-300 transition-colors group-hover:text-[#002187] md:block" />
                  </button>
                </li>
              );
            })}
          </ul>
          {rows.length > LIST_STORES && (
            <div className="border-t border-slate-100 px-3 py-2 sm:px-4">
              <MoreButton open={all} onClick={() => setAll((v) => !v)} total={rows.length} />
            </div>
          )}
        </>
      )}
    </Panel>
  );
}

/* ---------- Loja ---------- */

/** Números da loja contra a referência; laranja quando está pior que ela. */
function Vital({ icon: Icon, label, value, reference, bad }: { icon: LucideIcon; label: string; value: string; reference: string; bad: boolean }) {
  return (
    <div className={`min-w-0 rounded-2xl border p-3.5 ${bad ? "border-[#F7915E]/40 bg-[#F7915E]/[0.07]" : "border-slate-200/70 bg-slate-50/70"}`}>
      <p className="flex items-center gap-1.5 text-xs text-slate-500">
        <Icon className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{label}</span>
      </p>
      <p className={`mt-1 text-lg font-semibold tabular-nums ${bad ? "text-[#b8501c]" : "text-slate-900"}`}>{value}</p>
      <p className="text-xs tabular-nums text-slate-500">{reference}</p>
    </div>
  );
}

function StoreProblems({ store }: { store: StoreGaps }) {
  if (!store.gaps.length && !store.idle.length) return <p className="text-sm text-slate-500">Nenhum gap relevante no período.</p>;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {store.gaps.map((gap, i) => (
        <GapCard key={gap.kind} gap={gap} main={i === 0} />
      ))}
      {store.idle[0] && <IdleCard item={store.idle[0]} />}
    </div>
  );
}

function StoreDialog({ store, data, onClose, onDetails }: { store: StoreGaps; data: GapReport; onClose: () => void; onDetails: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const { name, place } = storeName(store);
  const { totals: t } = store;
  const { refs } = data;
  const ticket = ratio(t.gross, t.orders);
  const recurring = ratio(t.recurring, t.customers);
  const returns = ratio(t.returned, t.gross);
  const has = (kind: GapKind) => store.gaps.some((g) => g.kind === kind);
  return (
    <EntityDialog
      titleId="gap-loja"
      title={`Problemas e soluções: ${name}`}
      description=""
      onClose={onClose}
      size="center"
      header={
        <div className="flex items-center gap-3">
          <IconChip icon={Store} />
          <div className="min-w-0">
            <p className="text-lg font-semibold leading-tight tracking-tight text-slate-900">{name}</p>
            {place && (
              <p className="mt-0.5 flex items-center gap-1 text-[13px] text-slate-500">
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{place}</span>
              </p>
            )}
          </div>
        </div>
      }
    >
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
        <Vital icon={ReceiptText} label="Ticket médio" value={moneyFull(ticket)} reference={`Média ${moneyFull(refs.ticket)}`} bad={has("ticket")} />
        <Vital icon={ShoppingBag} label="Vendas por mês" value={int(t.perMonth)} reference={`Antes ${int(t.perMonthCmp)}`} bad={has("volume")} />
        <Vital icon={Repeat2} label="Clientes que voltam" value={data.profileOk ? share(recurring) : "—"} reference={data.profileOk ? `Média ${share(refs.recurring)}` : "Sem histórico"} bad={has("recorrencia")} />
        <Vital icon={Undo2} label="Vendas devolvidas" value={share(returns)} reference={`Média ${share(refs.returns)}`} bad={has("devolucao")} />
      </div>
      <h3 className="mb-3 mt-6 text-base font-semibold text-slate-900">Problemas e como resolver</h3>
      <StoreProblems store={store} />
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <p className="text-xs text-slate-500">Valores estimados para 30 dias. Não devem ser somados.</p>
        <button type="button" onClick={onDetails} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-[#051647] px-4 text-[13px] font-semibold text-white transition-colors hover:bg-[#002187]">
          Ver por que aconteceu <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </EntityDialog>
  );
}

/** Gaps de uma loja só, como um bloco do cartão de fatores em "Por que aconteceu". */
export function StoreGapsList({ filters, store }: { filters: Filters; store: number }) {
  const { data, error } = useJson<GapReport>(`/api/inteligencia/gaps?${filters.query}`);
  const current = data?.stores.find((s) => s.code === store);
  if (error) return <ErrorBox message={error} />;
  if (!data) return <p className="text-[13px] text-slate-500">Calculando os gaps da loja…</p>;
  if (!current) return <p className="text-[13px] text-slate-500">A loja não teve vendas nesses períodos.</p>;
  return (
    <>
      <StoreProblems store={current} />
      <p className="mt-3 text-xs text-slate-500">Valores estimados para 30 dias. Eles se sobrepõem em parte, por isso não devem ser somados.</p>
    </>
  );
}
