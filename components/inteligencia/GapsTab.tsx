"use client";

import { useMemo, useState } from "react";
import { ArrowRight, Boxes, CheckCircle2, ChevronDown, PackageX, Repeat2, ShoppingBag, Store, Target, Undo2, type LucideIcon } from "lucide-react";
import { GAP_AREA, GAP_TITLE, idleStep, networkGaps, networkIdle, networkShortages, shortageStep, topShortage, type GapArea, type GapReport, type Idle, type Shortage, type StoreGaps } from "@/lib/inteligencia/gaps";
import type { Filters } from "@/components/inteligencia/IntelligenceDashboard";
import { Bar, catLabel, ErrorBox, int, Loading, money, Notice, Panel, Seg, useJson } from "@/components/inteligencia/kit";

export const AREA: Record<GapArea, { label: string; icon: LucideIcon; chip: string; color: string }> = {
  venda: { label: "Venda", icon: ShoppingBag, chip: "bg-[#002187]/10 text-[#002187]", color: "#002187" },
  relacionamento: { label: "Relacionamento", icon: Repeat2, chip: "bg-[#C4D600]/25 text-[#5b6400]", color: "#9aa800" },
  estoque: { label: "Estoque", icon: Boxes, chip: "bg-slate-200/70 text-slate-700", color: "#64748b" },
  devolucao: { label: "Devolução", icon: Undo2, chip: "bg-[#F7915E]/15 text-[#b8501c]", color: "#F7915E" },
};

export function AreaChip({ area }: { area: GapArea }) {
  const { icon: Icon, label, chip } = AREA[area];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${chip}`}>
      <Icon className="h-3 w-3" />
      {label}
    </span>
  );
}

function Steps({ steps }: { steps: string[] }) {
  return (
    <div className="mt-3">
      <p className="text-[11px] font-semibold text-slate-500">Como resolver</p>
      <ul className="mt-1 space-y-1">
        {steps.map((step) => (
          <li key={step} className="flex items-start gap-2 text-[13px] leading-relaxed text-slate-700">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#9aa800]" />
            <span className="min-w-0 break-words">{step}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const perMonth = (value: number) => `${money(value)} por mês`;
const piecesText = (n: number) => `${int(n)} ${Math.round(n) === 1 ? "peça" : "peças"}`;

/** Estoque em duas leituras: o que falta (venda em risco) e o que está parado (dinheiro preso). */
function StockGap({ shortage, idle, large = false }: { shortage: Shortage | null; idle: Idle | null; large?: boolean }) {
  const size = large ? "text-2xl" : "text-base";
  if (!shortage && !idle) return <p className="text-[13px] text-slate-500">Sem falta nem peça parada em armações e solares.</p>;
  return (
    <div className={large ? "space-y-5" : "space-y-4"}>
      {shortage && (
        <div>
          <p className="text-[13px] font-semibold text-slate-900">
            Falta {shortage.brand} <span className="font-normal text-slate-500">({catLabel(shortage.category)})</span>
          </p>
          <p className={`${size} font-semibold tabular-nums text-[#b8501c]`}>{perMonth(shortage.value)}</p>
          <p className="text-xs text-slate-500">{piecesText(shortage.missing)} a menos que o necessário para os próximos 30 dias.</p>
          <Steps steps={[shortageStep(shortage)]} />
        </div>
      )}
      {idle && (
        <div>
          <p className="text-[13px] font-semibold text-slate-900">
            Parado: {idle.brand} <span className="font-normal text-slate-500">({catLabel(idle.category)})</span>
          </p>
          <p className={`${size} font-semibold tabular-nums text-slate-900`}>{money(idle.value)}</p>
          <p className="text-xs text-slate-500">{piecesText(idle.pieces)} sem venda na loja há 90 dias, a preço de venda.</p>
          <Steps steps={[idleStep(idle)]} />
        </div>
      )}
    </div>
  );
}

const inRegion = (data: GapReport, region: Filters["region"]) => data.stores.filter((s) => region === "Todas" || s.region === region);

export function GapsTab({ filters, onOpenStore }: { filters: Filters; onOpenStore: (store: number) => void }) {
  const { data, error } = useJson<GapReport>(`/api/inteligencia/gaps?${filters.query}`);
  const [area, setArea] = useState<GapArea | "todas">("todas");
  const stores = useMemo(() => (data ? inRegion(data, filters.region) : []), [data, filters.region]);
  const network = useMemo(() => (data ? networkGaps(stores, data) : []), [data, stores]);
  const stock = useMemo(() => ({ shortage: networkShortages(stores)[0] ?? null, idle: networkIdle(stores)[0] ?? null }), [stores]);
  const rows = useMemo(
    () =>
      stores
        .map((store) => ({ store, gaps: store.gaps.filter((g) => area === "todas" || GAP_AREA[g.kind] === area) }))
        .filter((row) => row.gaps.length > 0)
        .sort((a, b) => b.gaps[0].value - a.gaps[0].value),
    [stores, area],
  );

  if (error) return <ErrorBox message={error} />;
  if (!data) return <Loading text="Procurando os gaps de cada loja…" />;

  const main = network[0];
  const max = Math.max(1, ...network.map((g) => g.value));
  const scope = filters.region === "Todas" ? "da rede" : `de ${filters.region}`;
  return (
    <div className="space-y-5">
      {!data.data.complete && <Notice tone="warn">Há dias ainda sincronizando nesses períodos: os números podem mudar.</Notice>}

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel icon={Target} tone="orange" title={`Principal gap ${scope}`} subtitle="Onde há mais venda a recuperar por mês." bodyClass="px-4 pb-5 sm:px-6">
          {main ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-base font-semibold text-slate-900">{GAP_TITLE[main.kind]}</p>
                <AreaChip area={GAP_AREA[main.kind]} />
              </div>
              <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums text-[#b8501c]">{perMonth(main.value)}</p>
              <p className="mt-1 text-[13px] leading-relaxed text-slate-600">{main.why}</p>
              <Steps steps={main.steps} />
            </>
          ) : (
            <p className="text-sm text-slate-500">Nenhum gap relevante no período.</p>
          )}
        </Panel>
        <Panel icon={PackageX} title={`Principal gap de estoque ${scope}`} subtitle="Armações e óculos solares: a marca que mais falta e a que mais está parada." bodyClass="px-4 pb-5 sm:px-6" delay={0.05}>
          <StockGap {...stock} large />
        </Panel>
      </div>

      {network.length > 1 && (
        <Panel icon={Target} title={`Todos os gaps ${scope}`} subtitle="Os valores se sobrepõem em parte (uma venda perdida por falta de produto também derruba o número de vendas), por isso não devem ser somados." bodyClass="space-y-4 px-4 pb-5 sm:px-6" delay={0.1}>
          {network.map((gap) => (
            <div key={gap.kind}>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[13px]">
                <span className="flex flex-wrap items-center gap-2 font-medium text-slate-800">
                  {GAP_TITLE[gap.kind]} <AreaChip area={GAP_AREA[gap.kind]} />
                </span>
                <span className="font-semibold tabular-nums text-slate-900">{perMonth(gap.value)}</span>
              </div>
              <Bar value={gap.value} max={max} color={AREA[GAP_AREA[gap.kind]].color} />
              <p className="mt-1 text-xs text-slate-500">{gap.why}</p>
            </div>
          ))}
        </Panel>
      )}

      <Panel
        icon={Store}
        tone="lime"
        title="Principal gap de cada loja"
        subtitle="Da loja com mais a recuperar para a com menos. Abra a loja para ver como resolver."
        actions={<Seg size="sm" value={area} onChange={setArea} options={[{ value: "todas", label: "Todas" }, ...(Object.keys(AREA) as GapArea[]).map((value) => ({ value, label: AREA[value].label }))]} />}
        delay={0.15}
      >
        {rows.length === 0 ? (
          <p className="px-6 pb-5 text-sm text-slate-500">Nenhuma loja com gap nessa categoria.</p>
        ) : (
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {rows.map(({ store, gaps }) => (
              <StoreRow key={store.code} store={store} gaps={gaps} onOpenStore={onOpenStore} />
            ))}
          </ul>
        )}
      </Panel>

      <p className="text-xs leading-relaxed text-slate-500">
        Valores estimados para 30 dias. Ticket, clientes que voltam e devoluções são comparados com a mediana das lojas da rede; número de vendas, com o período de comparação escolhido. Lojas com menos de 30 vendas no período só entram em estoque e número de vendas.
        {!data.profileOk && " O gap de clientes que voltam precisa de 12 meses de histórico antes do período e não foi calculado."}
      </p>
    </div>
  );
}

function StoreRow({ store, gaps, onOpenStore }: { store: StoreGaps; gaps: StoreGaps["gaps"]; onOpenStore: (store: number) => void }) {
  const [first, ...others] = gaps;
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-slate-50/60 sm:px-6 [&::-webkit-details-marker]:hidden">
          <span className="w-full min-w-0 text-[13px] font-semibold text-slate-900 sm:w-56">{store.label}</span>
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-[13px] text-slate-700">
            {GAP_TITLE[first.kind]} <AreaChip area={GAP_AREA[first.kind]} />
          </span>
          <span className="text-[13px] font-semibold tabular-nums text-[#b8501c]">{perMonth(first.value)}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
        </summary>
        <div className="grid gap-6 bg-slate-50/60 px-4 py-4 sm:px-6 lg:grid-cols-2">
          <div className="min-w-0">
            <p className="text-[13px] leading-relaxed text-slate-700">{first.why}</p>
            <Steps steps={first.steps} />
            {others.length > 0 && (
              <div className="mt-4">
                <p className="text-[11px] font-semibold text-slate-500">Outros gaps da loja</p>
                <ul className="mt-1 space-y-1 text-[13px] text-slate-700">
                  {others.map((gap) => (
                    <li key={gap.kind} className="flex flex-wrap justify-between gap-x-3">
                      <span>{GAP_TITLE[gap.kind]}</span>
                      <span className="font-semibold tabular-nums">{perMonth(gap.value)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <button type="button" onClick={() => onOpenStore(store.code)} className="mt-4 inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#002187] hover:underline">
              Ver por que aconteceu <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="min-w-0">
            <p className="mb-2 text-[11px] font-semibold text-slate-500">Principal gap de estoque</p>
            <StockGap shortage={topShortage(store.shortages)} idle={store.idle[0] ?? null} />
          </div>
        </div>
      </details>
    </li>
  );
}

/** Gaps de uma loja só, dentro de "Por que aconteceu". */
export function StoreGapsCard({ filters, store }: { filters: Filters; store: number }) {
  const { data, error } = useJson<GapReport>(`/api/inteligencia/gaps?${filters.query}`);
  const current = data?.stores.find((s) => s.code === store);
  if (error) return <ErrorBox message={error} />;
  if (!data) return <Loading text="Calculando os gaps da loja…" />;
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Panel icon={Target} tone="orange" title="Gaps da loja e como resolver" subtitle="Estimativa do que a loja deixa de vender por mês. Os valores se sobrepõem em parte: não some." bodyClass="space-y-5 px-4 pb-5 sm:px-6">
        {current?.gaps.length ? (
          current.gaps.map((gap, i) => (
            <div key={gap.kind} className={i ? "border-t border-slate-100 pt-4" : ""}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                <span className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                  {GAP_TITLE[gap.kind]} <AreaChip area={GAP_AREA[gap.kind]} />
                </span>
                <span className="font-semibold tabular-nums text-[#b8501c]">{perMonth(gap.value)}</span>
              </div>
              <p className="mt-1 text-[13px] leading-relaxed text-slate-600">{gap.why}</p>
              <Steps steps={gap.steps} />
            </div>
          ))
        ) : (
          <p className="text-sm text-slate-500">Nenhum gap relevante no período.</p>
        )}
      </Panel>
      <Panel icon={PackageX} title="Principal gap de estoque da loja" subtitle="Armações e óculos solares." bodyClass="px-4 pb-5 sm:px-6" delay={0.05}>
        <StockGap shortage={topShortage(current?.shortages ?? [])} idle={current?.idle[0] ?? null} />
      </Panel>
    </div>
  );
}
