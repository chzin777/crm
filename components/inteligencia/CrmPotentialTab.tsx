"use client";

import { useState, type ReactNode } from "react";
import { Bar as ChartBar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BadgeDollarSign, CalendarRange, FlaskConical, Lightbulb, Megaphone, MessageCircle, Rocket, Trophy, Users } from "lucide-react";
import { perMessageOf, projectScenario, scenarioPreset, TREND_WEEKS, type CrmPotential, type ScenarioInput, type ScenarioName } from "@/lib/inteligencia/crm-potential";
import { Bar, change, COLORS, dateBR, dec, Empty, ErrorBox, int, Kpi, Loading, money, Notice, Panel, pct, Seg, shortDate, th, useJson } from "@/components/inteligencia/kit";

const share = (n: number) => `${dec(n * 100, 1)}%`;
const ratio = (part: number, total: number) => (total > 0 ? part / total : 0);

/** Quanto do faturamento vem do CRM hoje e até onde dá para chegar (rede inteira, 30 dias até ontem). */
export function CrmPotentialTab({ reload }: { reload: number }) {
  const { data, error } = useJson<CrmPotential>(`/api/inteligencia/potencial-crm?v=${reload}`);
  if (error && !data) return <ErrorBox message={error} />;
  if (!data) return <Loading text="Cruzando vendas, campanhas e conversas…" />;

  const { current, previous, messages } = data;
  const campaignShare = ratio(current.campaign, current.revenue);
  const whatsappShare = ratio(current.campaign + current.conversation, current.revenue);
  // Só compara quando o período anterior inteiro já tinha conversas registradas.
  const comparable = data.historySince !== null && data.historySince <= data.weeks[0].from;

  return (
    <div className="space-y-5">
      <Notice>
        Esta aba usa sempre a <strong className="font-semibold">rede inteira</strong> e os <strong className="font-semibold">30 dias até ontem</strong> ({dateBR(data.from)} a {dateBR(data.to)}). Os filtros de período e região acima não mudam estes números.
      </Notice>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={Megaphone} label="Faturamento vindo de campanhas" value={campaignShare} format={share} previous={comparable ? ratio(previous.campaign, previous.revenue) : undefined} sub={<span>{money(current.campaign)}</span>} />
        <Kpi icon={MessageCircle} tone="lime" label="WhatsApp no geral (com campanhas)" value={whatsappShare} format={share} previous={comparable ? ratio(previous.campaign + previous.conversation, previous.revenue) : undefined} sub={<span>{money(current.campaign + current.conversation)}</span>} delay={0.05} />
        <Kpi icon={Users} tone="orange" label="Base que já recebeu campanha" value={ratio(data.reached, data.reachable)} format={share} sub={<span>{int(data.reached)} de {int(data.reachable)} contatos alcançáveis</span>} delay={0.1} />
        <Kpi icon={BadgeDollarSign} tone="slate" label="Vendido por mensagem entregue" value={perMessageOf(data)} format={(n) => `R$ ${dec(n, 2)}`} sub={<span>{int(messages.delivered)} entregues em 30 dias</span>} delay={0.15} />
      </div>

      <Simulator data={data} campaignShare={campaignShare} whatsappShare={whatsappShare} />

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Trend data={data} />
        <Campaigns data={data} />
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Levers data={data} />
        <Uplift data={data} />
      </div>

      <p className="text-[11px] leading-relaxed text-slate-400">
        Campanha: compra dentro da janela de atribuição do último envio entregue. WhatsApp: campanha ou cliente que escreveu nos 30 dias até a compra. Conta pela data do pedido e inclui envios em massa sem nome, então pode diferir um pouco do Vendas ao vivo.
        Calculado em {new Date(data.updatedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" })}; atualiza a cada hora.
      </p>
    </div>
  );
}

/* ---------- Simulador ---------- */

function Simulator({ data, campaignShare, whatsappShare }: { data: CrmPotential; campaignShare: number; whatsappShare: number }) {
  const [mode, setMode] = useState<ScenarioName | "personalizado">("realista");
  const [custom, setCustom] = useState<ScenarioInput>(() => scenarioPreset("realista", data));
  if (data.messages.delivered === 0 || data.current.revenue <= 0)
    return (
      <Panel icon={Rocket} title="Até onde dá para chegar">
        <Empty icon={Megaphone} title="Ainda não dá para projetar" text="A projeção parte do resultado das campanhas dos últimos 30 dias, e não houve mensagem entregue nesse período." />
      </Panel>
    );

  const input = mode === "personalizado" ? custom : scenarioPreset(mode, data);
  const result = projectScenario(input, data);
  const adjust = (patch: Partial<ScenarioInput>) => {
    setCustom({ ...input, ...patch });
    setMode("personalizado");
  };
  const choose = (next: ScenarioName | "personalizado") => {
    if (next === "personalizado") setCustom(input);
    setMode(next);
  };
  const perMessage = perMessageOf(data);

  return (
    <Panel
      icon={Rocket}
      tone="lime"
      title="Até onde dá para chegar"
      subtitle="Estimativa por mês, sobre o faturamento atual. Não é promessa: parte do resultado real dos últimos 30 dias e muda conforme as premissas abaixo."
      actions={
        <Seg
          size="sm"
          value={mode}
          onChange={choose}
          options={[
            { value: "realista", label: "Realista" },
            { value: "otimista", label: "Otimista" },
            { value: "personalizado", label: "Personalizado" },
          ]}
        />
      }
    >
      <div className="grid gap-6 px-4 pb-5 sm:px-6 sm:pb-6 lg:grid-cols-2">
        <div className="space-y-5">
          <Goal label="Campanhas" now={campaignShare} next={result.campaignShare} value={result.campaignRevenue} color={COLORS.brand2} />
          <Goal label="WhatsApp no geral" now={whatsappShare} next={result.whatsappShare} value={result.whatsappRevenue} color={COLORS.orange} />
          <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-600">
            Custo estimado das mensagens: <strong className="font-semibold text-slate-900">{money(result.cost)} por mês</strong> (R$ {dec(data.messageCost, 2)} por mensagem de marketing entregue).
          </p>
        </div>
        <div className="space-y-5">
          <Slider label="Mensagens entregues por mês" value={input.messages} min={0} max={Math.max(data.reachable, input.messages)} step={1000} display={int(input.messages)} hint={`Hoje: ${int(data.messages.delivered)} · ${share(ratio(input.messages, data.reachable))} da base alcançável`} onChange={(messages) => adjust({ messages })} />
          <Slider label="Vendido por mensagem" value={input.perMessage} min={0} max={Math.max(20, Math.ceil(perMessage * 2))} step={0.1} display={`R$ ${dec(input.perMessage, 2)}`} hint={`Hoje: R$ ${dec(perMessage, 2)} · costuma cair quando o público aumenta`} onChange={(value) => adjust({ perMessage: value })} />
          <Slider label="Vendas vindas de conversas" value={input.conversationFactor} min={1} max={8} step={0.5} display={`${dec(input.conversationFactor)}x`} hint={`Hoje: ${money(data.current.conversation)} em 30 dias, fora as campanhas`} onChange={(conversationFactor) => adjust({ conversationFactor })} />
        </div>
      </div>
    </Panel>
  );
}

function Goal({ label, now, next, value, color }: { label: string; now: number; next: number; value: number; color: string }) {
  const max = Math.max(now, next, 0.4);
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-x-3">
        <p className="text-[13px] font-medium text-slate-600">{label}</p>
        <p className="text-xs tabular-nums text-slate-500">{money(value)} por mês</p>
      </div>
      <p className="mt-0.5 text-3xl font-semibold tracking-tight text-slate-900 tabular-nums">{share(next)}</p>
      <div className="mt-2 space-y-1.5">
        <GoalBar text="Hoje" value={now} max={max} color={COLORS.muted} />
        <GoalBar text="Cenário" value={next} max={max} color={color} />
      </div>
    </div>
  );
}

const GoalBar = ({ text, value, max, color }: { text: string; value: number; max: number; color: string }) => (
  <div className="grid grid-cols-[52px_minmax(0,1fr)_46px] items-center gap-2 text-[11px] text-slate-500">
    <span>{text}</span>
    <Bar value={value} max={max} color={color} />
    <span className="text-right font-semibold tabular-nums text-slate-700">{share(value)}</span>
  </div>
);

function Slider({ label, value, min, max, step, display, hint, onChange }: { label: string; value: number; min: number; max: number; step: number; display: string; hint: string; onChange: (value: number) => void }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-medium text-slate-600">{label}</span>
        <span className="text-sm font-semibold tabular-nums text-slate-900">{display}</span>
      </span>
      <input type="range" value={value} min={min} max={max} step={step} aria-valuetext={display} onChange={(event) => onChange(Number(event.target.value))} className="mt-2 w-full cursor-pointer accent-[#002187]" />
      <span className="block text-[11px] text-slate-500">{hint}</span>
    </label>
  );
}

/* ---------- Evolução e campanhas ---------- */

const SERIES = [
  { key: "campaign", label: "Campanhas", color: COLORS.brand2 },
  { key: "conversation", label: "Conversas (sem campanha)", color: COLORS.orange },
] as const;

function Trend({ data }: { data: CrmPotential }) {
  return (
    <Panel icon={CalendarRange} title="Evolução por semana" subtitle={`Parte do faturamento da rede que veio do WhatsApp nas últimas ${TREND_WEEKS} semanas.${data.historySince && data.historySince > data.weeks[0].from ? ` O CRM registra conversas desde ${dateBR(data.historySince)}.` : ""}`}>
      <div className="px-4 pb-5 sm:px-6">
        <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
          {SERIES.map((item) => (
            <span key={item.key} className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: item.color }} />
              {item.label}
            </span>
          ))}
        </div>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.weeks} margin={{ top: 4, right: 0, bottom: 0, left: -12 }}>
              <CartesianGrid vertical={false} stroke="rgba(15,23,42,0.06)" />
              <XAxis dataKey="to" tickFormatter={shortDate} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#64748b" }} />
              <YAxis tickFormatter={(value: number) => `${Math.round(value * 100)}%`} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#64748b" }} />
              <Tooltip cursor={{ fill: "rgba(15,23,42,0.04)" }} content={({ active, payload }) => (active && payload?.length ? <WeekTip week={payload[0].payload as CrmPotential["weeks"][number]} /> : null)} />
              {SERIES.map((item, i) => (
                <ChartBar key={item.key} dataKey={item.key} stackId="share" fill={item.color} stroke="#ffffff" strokeWidth={1} maxBarSize={36} radius={i === SERIES.length - 1 ? [4, 4, 0, 0] : undefined} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </Panel>
  );
}

function WeekTip({ week }: { week: CrmPotential["weeks"][number] }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 shadow-lg">
      <p className="font-semibold text-slate-900">
        {shortDate(week.from)} a {shortDate(week.to)}
      </p>
      {SERIES.map((item) => (
        <p key={item.key} className="mt-0.5 flex justify-between gap-4 tabular-nums">
          {item.label} <strong className="font-semibold text-slate-900">{share(week[item.key])}</strong>
        </p>
      ))}
    </div>
  );
}

function Campaigns({ data }: { data: CrmPotential }) {
  return (
    <Panel icon={Trophy} tone="orange" title="Campanhas que mais venderam" subtitle={`Últimas ${TREND_WEEKS} semanas. O vendido por mensagem mostra quais vale repetir.`}>
      {data.campaigns.length === 0 ? (
        <Empty icon={Megaphone} title="Nenhuma campanha no período" />
      ) : (
        <div className="overflow-x-auto pb-3">
          <table className="w-full min-w-[460px] text-[13px]">
            <thead>
              <tr className="border-b border-slate-100">
                <th className={`${th} pl-4 text-left sm:pl-6`}>Campanha</th>
                <th className={`${th} text-right`}>Entregues</th>
                <th className={`${th} text-right`}>Pedidos</th>
                <th className={`${th} text-right`}>Vendido</th>
                <th className={`${th} pr-4 text-right sm:pr-6`}>Por mensagem</th>
              </tr>
            </thead>
            <tbody>
              {data.campaigns.map((row) => (
                <tr key={row.name} className="border-b border-slate-50 last:border-0">
                  <td className="max-w-[220px] truncate py-2.5 pl-4 pr-3 font-medium text-slate-800 sm:pl-6" title={row.name}>{row.name}</td>
                  <td className="px-3 text-right tabular-nums text-slate-600">{int(row.delivered)}</td>
                  <td className="px-3 text-right tabular-nums text-slate-600">{int(row.orders)}</td>
                  <td className="whitespace-nowrap px-3 text-right font-semibold tabular-nums text-slate-900">{money(row.revenue)}</td>
                  <td className="py-2.5 pl-3 pr-4 text-right tabular-nums text-slate-600 sm:pr-6">{row.delivered > 0 ? `R$ ${dec(row.revenue / row.delivered, 2)}` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

/* ---------- O que fazer ---------- */

function Levers({ data }: { data: CrmPotential }) {
  const { messages, current } = data;
  const best = [...data.campaigns].filter((row) => row.delivered >= 500 && row.revenue > 0).sort((a, b) => b.revenue / b.delivered - a.revenue / a.delivered)[0];
  const average = perMessageOf(data);
  const gain = best && average > 0 ? change(best.revenue / best.delivered, average) : null;
  const levers: { title: string; text: ReactNode }[] = [
    { title: "Falar com mais gente da base", text: <>{int(Math.max(0, data.reachable - data.reached))} contatos alcançáveis ainda não receberam nenhuma campanha.</> },
    ...(best && gain !== null && gain > 0 ? [{ title: "Repetir o que funciona", text: <>“{best.name}” vendeu R$ {dec(best.revenue / best.delivered, 2)} por mensagem, {pct(gain)} acima da média dos últimos 30 dias.</> }] : []),
    { title: "Responder rápido quem retorna", text: <>{int(messages.replied)} clientes responderam às campanhas em 30 dias. É o contato mais perto da compra.</> },
    { title: "Limpar números ruins", text: <>{int(messages.failed)} envios falharam em 30 dias ({share(ratio(messages.failed, messages.attempted))} das tentativas).</> },
    { title: "Trazer de volta quem já comprou", text: <>{pct(ratio(current.recurring, current.revenue))} do faturamento vem de clientes recorrentes. É o teto das campanhas para a base.</> },
  ];
  return (
    <Panel icon={Lightbulb} tone="lime" title="O que mais ajuda a crescer">
      <ol className="space-y-3 px-4 pb-5 sm:px-6">
        {levers.map((lever, i) => (
          <li key={lever.title} className="flex gap-3">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#051647] text-[11px] font-bold text-white">{i + 1}</span>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-slate-900">{lever.title}</p>
              <p className="break-words text-xs leading-relaxed text-slate-600">{lever.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function Uplift({ data }: { data: CrmPotential }) {
  return (
    <Panel icon={FlaskConical} tone="slate" title="Quanto disso é venda a mais de verdade?" subtitle="Parte de quem recebeu a campanha compraria de qualquer jeito.">
      <div className="space-y-3 px-4 pb-5 text-xs leading-relaxed text-slate-600 sm:px-6">
        {data.uplift ? (
          <>
            <p className="text-3xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {pct(data.uplift.low)} a {pct(data.uplift.high)}
            </p>
            <p>
              É a parte das compras após o envio acima do ritmo normal das mesmas pessoas, comparando com os 8 dias antes da mensagem e com um mês antes. Nos 30 dias, seriam cerca de {money(data.current.campaign * data.uplift.low)} a {money(data.current.campaign * data.uplift.high)} de venda nova.
            </p>
          </>
        ) : (
          <p>Ainda há poucas compras após os envios para estimar.</p>
        )}
        <p className="rounded-xl bg-slate-50 px-3 py-2.5">
          É uma aproximação: datas como a Black Friday aumentam a venda mesmo sem mensagem. Para medir de verdade, deixe uns 10% do público sem receber a campanha e compare as compras dos dois grupos.
        </p>
      </div>
    </Panel>
  );
}
