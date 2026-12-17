"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarClock, CircleCheck, Frown, Gift, Hourglass } from "lucide-react";
import { Skel, cardClass } from "@/components/dashboard/DashboardKit";
import { todayTasks, type TodayCounts, type TodayTask } from "@/lib/today-tasks";

const REFRESH_MS = 60_000;
const ICONS: Record<TodayTask["id"], React.ElementType> = { waiting: Hourglass, returns: CalendarClock, nps: Frown, rewards: Gift };

/** "O que fazer hoje": o que pede ação agora, com atalho para a tela que resolve. Laranja só no que está parado. */
export function TodayPanel() {
  const [state, setState] = useState<{ tasks: TodayTask[] } | "loading" | "error">("loading");

  useEffect(() => {
    let alive = true;
    const load = () => {
      if (document.hidden) return;
      fetch("/api/dashboard/today", { cache: "no-store" })
        .then(async (response) => {
          const body = (await response.json().catch(() => null)) as { data?: TodayCounts } | null;
          if (!response.ok || !body?.data) throw new Error();
          if (alive) setState({ tasks: todayTasks(body.data, Date.now()) });
        })
        // Falha passageira numa atualização não apaga o que já está na tela.
        .catch(() => { if (alive) setState((current) => (typeof current === "object" ? current : "error")); });
    };
    load();
    const timer = window.setInterval(load, REFRESH_MS);
    window.addEventListener("focus", load);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, []);

  if (state === "error") return <p role="alert" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">Não foi possível carregar as pendências de hoje. Vamos tentar de novo em instantes.</p>;
  const tasks = typeof state === "object" ? state.tasks : null;
  if (tasks && tasks.length === 0) return null;
  const open = tasks?.filter((task) => task.value > 0).length ?? 0;

  return (
    <section aria-labelledby="today-title" aria-busy={!tasks} className="space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="today-title" className="text-lg font-semibold tracking-tight text-[#051647]">O que fazer hoje</h2>
        {tasks && open === 0 && <p className="inline-flex items-center gap-1.5 text-sm text-emerald-700"><CircleCheck className="h-4 w-4 self-center" />Tudo em dia</p>}
      </div>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {!tasks
          ? Array.from({ length: 4 }, (_, index) => <li key={index} className={`${cardClass} p-4`}><Skel className="h-4 w-32" /><Skel className="mt-3 h-8 w-16" /><Skel className="mt-3 h-3 w-40" /></li>)
          : tasks.map((task) => {
              const Icon = ICONS[task.id];
              return (
                <li key={task.id} className="min-w-0">
                  <Link href={task.href} className={`group flex h-full cursor-pointer flex-col rounded-2xl border p-4 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#002187] ${task.urgent ? "border-[#F7915E] bg-[#FFF4EC] hover:bg-[#FFEBDD]" : "border-slate-200 bg-white hover:border-[#002187]/40"}`}>
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#051647]">{task.title}</span>
                      <Icon className={`h-5 w-5 shrink-0 ${task.urgent ? "text-[#9a3d12]" : "text-[#002187]"}`} aria-hidden />
                    </span>
                    <span className="mt-1 text-3xl font-bold tabular-nums text-[#051647]">{task.value.toLocaleString("pt-BR")}</span>
                    <span className={`mt-1 flex-1 text-xs ${task.urgent ? "text-[#7a300d]" : "text-slate-500"}`}>{task.hint}</span>
                    <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#002187]">{task.value > 0 ? "Resolver" : "Abrir"}<ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden /></span>
                  </Link>
                </li>
              );
            })}
      </ul>
    </section>
  );
}
