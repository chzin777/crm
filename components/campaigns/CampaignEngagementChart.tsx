"use client";

import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Clock3, Eye, MessageCircleReply, Sunrise } from "lucide-react";
import { ChartTooltip, chartTheme } from "@/components/dashboard/DashboardKit";
import { useCrmTheme } from "@/hooks/useCrmTheme";
import { durationLabel, type CampaignEngagement } from "@/lib/campaign-engagement";

const hourLabel = (hour: number) => `${String(hour).padStart(2, "0")}h`;

/**
 * Leituras e respostas por hora do dia (Brasília) de um disparo, com a hora campeã e o tempo típico até ler/responder:
 * base para escolher o horário do próximo envio. `id` é o da campanha ou `bulk:<lote>`.
 */
export function CampaignEngagementChart({ id, refreshKey = 0 }: { id: string; refreshKey?: number }) {
  const { isDark } = useCrmTheme();
  const theme = chartTheme(isDark);
  const [data, setData] = useState<CampaignEngagement | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/campaigns/${encodeURIComponent(id)}/engagement`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as { data?: CampaignEngagement; error?: string } | null;
        if (!response.ok || !body?.data) throw new Error(body?.error ?? "Não foi possível carregar os horários.");
        setData(body.data);
        setError("");
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Não foi possível carregar os horários.");
      });
    return () => controller.abort();
  }, [id, refreshKey]);

  if (error) return <p role="alert" className="text-xs font-medium text-[#9a3d12] dark:text-[#F7915E]">{error}</p>;
  if (!data) return <div className="h-48 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/50" aria-busy="true" />;
  if (data.read === 0 && data.replied === 0) {
    return <p className="rounded-xl bg-slate-50 px-3 py-4 text-center text-xs text-slate-500 dark:bg-slate-800/40 dark:text-slate-400">Ainda sem leituras registradas para mostrar os melhores horários.</p>;
  }

  const visible = data.hours.filter((slot) => slot.hour >= 6 || slot.read > 0 || slot.replied > 0).map((slot) => ({ ...slot, label: hourLabel(slot.hour) }));
  const stats = [
    { icon: Sunrise, label: "Melhor horário", value: data.bestHour === null ? "—" : `${hourLabel(data.bestHour)}–${hourLabel((data.bestHour + 1) % 24)}`, hint: data.replied > 0 ? "mais respostas" : "mais leituras" },
    { icon: Eye, label: "Tempo até ler", value: durationLabel(data.medianReadMinutes), hint: "metade lê até aqui" },
    { icon: MessageCircleReply, label: "Tempo até responder", value: durationLabel(data.medianReplyMinutes), hint: "metade responde até aqui" },
  ];

  return (
    <div className="min-w-0 space-y-3">
      <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-3">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div key={stat.label} className="min-w-0 rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/50">
              <p className="flex min-w-0 items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400"><Icon className="h-3 w-3 shrink-0" /><span className="truncate">{stat.label}</span></p>
              <p className="mt-0.5 whitespace-nowrap text-sm font-bold tabular-nums text-slate-900 dark:text-white">{stat.value}</p>
              <p className="truncate text-[10px] text-slate-400">{stat.hint}</p>
            </div>
          );
        })}
      </div>
      <div className="h-44 min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={visible} margin={{ top: 4, right: 4, bottom: 0, left: -24 }} barGap={1}>
            <CartesianGrid vertical={false} stroke={theme.grid} />
            <XAxis dataKey="label" tick={{ fill: theme.tick, fontSize: 10 }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={8} />
            <YAxis allowDecimals={false} tick={{ fill: theme.tick, fontSize: 10 }} axisLine={false} tickLine={false} />
            <Tooltip cursor={{ fill: theme.cursor }} content={<ChartTooltip />} />
            <Bar dataKey="read" name="Leituras" fill={isDark ? "#4f6bd8" : "#002187"} radius={[3, 3, 0, 0]} maxBarSize={14} />
            <Bar dataKey="replied" name="Respostas" fill="#C4D600" radius={[3, 3, 0, 0]} maxBarSize={14} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="flex items-center gap-1 text-[10px] text-slate-400"><Clock3 className="h-3 w-3 shrink-0" />Hora em que cada cliente leu ou respondeu (Brasília).</p>
    </div>
  );
}
