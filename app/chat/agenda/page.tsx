"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlarmClock, CalendarCheck, CalendarClock, CalendarDays, CalendarRange, Check, ChevronLeft, ChevronRight, List, MessageSquare, Plus, Search, UserRound, X } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useToast } from "@/components/ToastProvider";
import { AgendaCustomerDialog } from "@/components/chat/AgendaCustomerDialog";
import { FollowUpDialog } from "@/components/chat/ScheduleDialogs";
import { EmptyState, FilterSelect, RefreshButton, cardClass } from "@/components/dashboard/DashboardKit";
import { usePhoneDisplay } from "@/hooks/usePhoneDisplay";
import { addDays, brDay, formatBr } from "@/lib/br-time";
import { groupByDay, isOverdue, monthGrid, monthOf, monthRange, shiftMonth, type AgendaItem, type AgendaPayload, type AgendaStatus } from "@/lib/chat/agenda";

type View = "calendar" | "list";
/** Recorte da lista: o mês navegado ou um atalho dos cartões. */
type Period = "month" | "today" | "next7" | "any";
type Target = { conversationId: string; name: string; followUp?: { id: string; dueAt: string; note: string } };

const REFRESH_MS = 60_000;
const MAX_CHIPS = 3;
const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const STATUS_OPTIONS: { value: AgendaStatus; label: string }[] = [
  { value: "overdue", label: "Atrasados" },
  { value: "completed", label: "Concluídos" },
  { value: "cancelled", label: "Cancelados" },
  { value: "all", label: "Todos os status" },
];

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const atNoon = (day: string) => new Date(`${day}T12:00:00Z`);
const monthLabel = (month: string) => capitalize(formatBr(atNoon(`${month}-01`), { month: "long", year: "numeric" }));
const dayLabel = (day: string, today: string) => {
  const text = capitalize(formatBr(atNoon(day), { weekday: "long", day: "2-digit", month: "long" }));
  return day === today ? `Hoje · ${text}` : day === addDays(today, 1) ? `Amanhã · ${text}` : text;
};
const timeLabel = (iso: string) => formatBr(iso, { hour: "2-digit", minute: "2-digit" });
const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const chipTone = (item: AgendaItem) =>
  item.status === "COMPLETED"
    ? "bg-[#C4D600]/25 text-[#4d5500] dark:bg-[#C4D600]/15 dark:text-[#C4D600]"
    : item.status === "CANCELLED"
      ? "bg-slate-100 text-slate-400 line-through dark:bg-white/5 dark:text-slate-500"
      : isOverdue(item)
        ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
        : "bg-[#002187]/10 text-[#002187] dark:bg-[#002187]/50 dark:text-sky-200";
const dotTone = (item: AgendaItem) => (item.status === "COMPLETED" ? "bg-[#C4D600]" : item.status === "CANCELLED" ? "bg-slate-300 dark:bg-slate-600" : isOverdue(item) ? "bg-rose-500" : "bg-[#002187] dark:bg-sky-300");
const statusLabel = (item: AgendaItem) => (item.status === "COMPLETED" ? "Concluído" : item.status === "CANCELLED" ? "Cancelado" : isOverdue(item) ? "Atrasado" : "Pendente");

const iconButton = "grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-xl border border-slate-200/80 bg-white/90 text-slate-500 shadow-sm transition-colors hover:text-slate-900 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:text-white";
const ghostAction = "inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10";
const primaryButton = "inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#051647] px-4 text-sm font-semibold text-white shadow-sm hover:bg-[#002187] dark:bg-[#C4D600] dark:text-[#051647]";

/** /chat/agenda: clientes com retorno agendado, em calendário mensal ou lista por dia. */
export default function AgendaPage() {
  const toast = useToast();
  const phoneDisplay = usePhoneDisplay();
  const [today, setToday] = useState(() => brDay());
  const [view, setView] = useState<View>("calendar");
  const [month, setMonth] = useState(() => monthOf(brDay()));
  const [selectedDay, setSelectedDay] = useState(() => brDay());
  const [period, setPeriod] = useState<Period>("month");
  const [status, setStatus] = useState<AgendaStatus>("pending");
  // Vazio = toda a equipe (quem só vê a própria agenda recebe só a sua, o servidor garante); "me" = só os meus.
  const [owner, setOwner] = useState("");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<AgendaPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [picking, setPicking] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const [cancelling, setCancelling] = useState<AgendaItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const request = useRef(0);

  const grid = useMemo(() => monthGrid(month), [month]);
  const query = useMemo(() => {
    const params = new URLSearchParams({ status });
    if (owner !== "me") params.set("userId", owner || "all");
    const range =
      view === "calendar" ? { from: grid[0], to: grid[grid.length - 1] }
        : period === "today" ? { from: today, to: today }
          : period === "next7" ? { from: today, to: addDays(today, 6) }
            : period === "month" ? monthRange(month) : null;
    if (range) {
      params.set("from", range.from);
      params.set("to", range.to);
    }
    return params.toString();
  }, [status, owner, view, grid, period, today, month]);

  const load = useCallback(async (silent = false) => {
    const current = ++request.current;
    if (!silent) setLoading(true);
    const response = await fetch(`/api/chat/follow-ups?${query}`, { cache: "no-store" }).catch(() => null);
    const body = response?.ok ? ((await response.json().catch(() => null)) as AgendaPayload | null) : null;
    // Só a consulta mais recente vale: trocar de mês rápido não pode trazer o mês anterior de volta.
    if (current !== request.current) return;
    setLoading(false);
    if (body) {
      setData(body);
      setFailed(false);
    } else if (!silent) {
      setData(null);
      setFailed(true);
    }
  }, [query]);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- busca inicial e a cada troca de filtro
    const refresh = () => {
      if (document.hidden) return;
      setToday(brDay());
      void load(true);
    };
    const timer = window.setInterval(refresh, REFRESH_MS);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [load]);

  const items = useMemo(() => {
    const term = normalize(search.trim());
    const digits = term.replace(/\D/g, "");
    const all = data?.items ?? [];
    if (!term) return all;
    return all.filter((item) => normalize(`${item.customerName} ${item.note} ${item.userName}`).includes(term) || (phoneDisplay.canSeeFull && digits.length >= 4 && item.phone.replace(/\D/g, "").includes(digits)));
  }, [data, search, phoneDisplay.canSeeFull]);
  const byDay = useMemo(() => groupByDay(items), [items]);

  const goToMonth = (next: string) => {
    setMonth(next);
    setPeriod("month");
    setSelectedDay(next === monthOf(today) ? today : `${next}-01`);
  };
  const goToToday = () => {
    setMonth(monthOf(today));
    setSelectedDay(today);
    setPeriod("month");
  };
  const pickDay = (day: string) => {
    setSelectedDay(day);
    if (monthOf(day) !== month) setMonth(monthOf(day));
  };
  const openList = (nextPeriod: Period, nextStatus: AgendaStatus) => {
    setView("list");
    setPeriod(nextPeriod);
    setStatus(nextStatus);
    if (nextPeriod === "month") setMonth(monthOf(today));
  };

  const finish = async (item: AgendaItem, next: "COMPLETED" | "CANCELLED") => {
    setBusyId(item.id);
    const response = await fetch(`/api/chat/follow-ups/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: next }) }).catch(() => null);
    setBusyId(null);
    if (response?.ok) {
      toast.success(next === "COMPLETED" ? "Retorno concluído" : "Retorno cancelado");
    } else {
      const body = (await response?.json().catch(() => null)) as { error?: string } | null;
      toast.error("Retorno não atualizado", body?.error ?? "Tente de novo.");
    }
    void load(true);
  };

  const canWrite = data?.canWrite === true;
  const summary = data?.summary;
  const cards = [
    { label: "Atrasados", value: summary?.overdue, hint: "Passaram da hora marcada", icon: AlarmClock, tone: summary?.overdue ? "text-rose-600 dark:text-rose-300" : "text-slate-400", period: "any", status: "overdue" },
    { label: "Hoje", value: summary?.today, hint: "Pendentes para hoje", icon: CalendarClock, tone: "text-[#F7915E]", period: "today", status: "pending" },
    { label: "Próximos 7 dias", value: summary?.next7, hint: "Pendentes, contando hoje", icon: CalendarRange, tone: "text-[#002187] dark:text-sky-300", period: "next7", status: "pending" },
    { label: "Concluídos", value: summary?.completedMonth, hint: "Da agenda deste mês", icon: CalendarCheck, tone: "text-[#7c8800] dark:text-[#C4D600]", period: "month", status: "completed" },
  ] as const;

  const renderItem = (item: AgendaItem) => {
    const name = phoneDisplay.name(item.customerName);
    const pending = item.status === "PENDING";
    return (
      <li key={item.id} className={`rounded-xl border p-3 ${isOverdue(item) ? "border-rose-200 bg-rose-50/60 dark:border-rose-500/30 dark:bg-rose-950/20" : "border-slate-200/80 dark:border-white/10"}`}>
        <div className="flex items-start gap-3">
          <span className="w-12 shrink-0 pt-0.5 text-sm font-bold tabular-nums text-[#051647] dark:text-white">{timeLabel(item.dueAt)}</span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p className="min-w-0 break-words text-sm font-semibold text-slate-900 dark:text-white">{name}</p>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold no-underline ${chipTone(item).replace("line-through ", "")}`}>{statusLabel(item)}</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">{phoneDisplay.show(item.phone)}</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-xs text-slate-700 dark:text-slate-200">{item.note || "Sem motivo informado"}</p>
            {data?.canSeeTeam && owner !== "me" && <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-400"><UserRound className="h-3 w-3" />{item.mine ? "Você" : item.userName}</p>}
            {item.status === "COMPLETED" && item.completedAt && <p className="mt-1 text-[11px] text-slate-400">Concluído em {formatBr(item.completedAt)}</p>}
          </div>
        </div>
        {(item.canOpen || (pending && canWrite)) && (
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {pending && canWrite && (
              <button type="button" disabled={busyId === item.id} onClick={() => void finish(item, "COMPLETED")} className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg bg-[#C4D600] px-2.5 text-xs font-semibold text-[#051647] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50">
                <Check className="h-3.5 w-3.5" />Concluir
              </button>
            )}
            {item.canOpen && <Link href={`/chat?c=${item.conversationId}`} className={ghostAction}><MessageSquare className="h-3.5 w-3.5" />Conversa</Link>}
            {pending && canWrite && (
              <>
                <button type="button" onClick={() => setTarget({ conversationId: item.conversationId, name, followUp: { id: item.id, dueAt: item.dueAt, note: item.note } })} className={ghostAction}><CalendarClock className="h-3.5 w-3.5" />Reagendar</button>
                <button type="button" disabled={busyId === item.id} onClick={() => setCancelling(item)} className={ghostAction}><X className="h-3.5 w-3.5" />Cancelar</button>
              </>
            )}
          </div>
        )}
      </li>
    );
  };

  const dayItems = byDay.get(selectedDay) ?? [];
  const listTitle = period === "today" ? "Hoje" : period === "next7" ? "Próximos 7 dias" : period === "any" ? "Todas as datas" : monthLabel(month);

  return (
    <div className="w-full min-w-0 space-y-4 pb-24 lg:pb-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F7915E]">Atendimento</p>
          <h1 className="text-2xl font-bold tracking-tight text-[#051647] dark:text-white">Agenda de retornos</h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Clientes com retorno agendado, no horário de Brasília.</p>
        </div>
        {canWrite && <button type="button" onClick={() => setPicking(true)} className={primaryButton}><Plus className="h-4 w-4" />Novo retorno</button>}
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((card) => (
          <button key={card.label} type="button" onClick={() => openList(card.period, card.status)} className={`${cardClass} cursor-pointer p-4 text-left transition-colors hover:border-slate-300 dark:hover:border-white/20`}>
            <span className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{card.label}</span>
              <card.icon className={`h-4 w-4 shrink-0 ${card.tone}`} />
            </span>
            <span className="mt-1 block text-2xl font-bold tabular-nums text-[#051647] dark:text-white">{card.value ?? "–"}</span>
            <span className="block text-[11px] text-slate-500 dark:text-slate-400">{card.hint}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Visualização" className="inline-flex h-10 items-center gap-0.5 rounded-xl border border-slate-200/80 bg-white/90 p-1 shadow-sm dark:border-white/10 dark:bg-white/[0.04]">
          {([["calendar", "Calendário", CalendarDays], ["list", "Lista", List]] as const).map(([value, label, Icon]) => (
            <button key={value} type="button" role="radio" aria-checked={view === value} onClick={() => { setView(value); if (value === "calendar") setPeriod("month"); }} className={`inline-flex h-full cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${view === value ? "bg-[#051647] text-white dark:bg-[#C4D600] dark:text-[#051647]" : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"}`}>
              <Icon className="h-3.5 w-3.5" />{label}
            </button>
          ))}
        </div>
        <FilterSelect icon={CalendarCheck} label="Status" allLabel="Pendentes" value={status === "pending" ? "" : status} options={STATUS_OPTIONS} onChange={(value) => setStatus((value || "pending") as AgendaStatus)} />
        {data?.canSeeTeam && (
          <FilterSelect icon={UserRound} label="Atendente" allLabel="Toda a equipe" value={owner} options={[{ value: "me", label: "Minha agenda" }, ...data.members.map((member) => ({ value: member.id, label: member.name }))]} onChange={setOwner} />
        )}
        <label className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar cliente ou motivo" aria-label="Buscar cliente ou motivo" className="h-10 w-full rounded-xl border border-slate-200/80 bg-white/90 pl-9 pr-3 text-sm text-slate-900 shadow-sm outline-none focus:border-[#002187] dark:border-white/10 dark:bg-white/[0.04] dark:text-white dark:focus:border-[#C4D600]" />
        </label>
        <RefreshButton loading={loading} onClick={() => void load()} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => goToMonth(shiftMonth(month, -1))} aria-label="Mês anterior" title="Mês anterior" className={iconButton}><ChevronLeft className="h-4 w-4" /></button>
        <button type="button" onClick={() => goToMonth(shiftMonth(month, 1))} aria-label="Próximo mês" title="Próximo mês" className={iconButton}><ChevronRight className="h-4 w-4" /></button>
        <h2 aria-live="polite" className="px-1 text-lg font-bold text-[#051647] dark:text-white">{view === "list" ? listTitle : monthLabel(month)}</h2>
        {(month !== monthOf(today) || selectedDay !== today || (view === "list" && period !== "month")) && (
          <button type="button" onClick={goToToday} className={ghostAction}>{view === "list" ? "Mês atual" : "Ir para hoje"}</button>
        )}
      </div>

      {data?.truncated && <p className="rounded-lg bg-[#F7915E]/10 px-3 py-2 text-xs text-slate-700 dark:text-slate-200">São muitos retornos: aparecem só os primeiros {data.items.length.toLocaleString("pt-BR")}. Filtre por atendente ou período.</p>}

      {failed ? (
        <div className={`${cardClass} p-8 text-center`}>
          <p role="alert" className="text-sm font-semibold text-slate-700 dark:text-slate-200">Não foi possível carregar a agenda.</p>
          <button type="button" onClick={() => void load()} className={`${primaryButton} mt-3`}>Tentar de novo</button>
        </div>
      ) : !data ? (
        <div className="flex justify-center py-16"><LoadingSpinner label="Carregando agenda..." /></div>
      ) : view === "calendar" ? (
        <div className={`grid items-start gap-4 transition-opacity xl:grid-cols-[minmax(0,1fr)_360px] ${loading ? "opacity-60" : ""}`}>
          <div className={`${cardClass} overflow-hidden`}>
            <div className="grid grid-cols-7 border-b border-slate-200/70 dark:border-white/10">
              {WEEKDAYS.map((weekday) => <span key={weekday} className="py-2 text-center text-[11px] font-semibold uppercase text-slate-500 dark:text-slate-400">{weekday}</span>)}
            </div>
            <div className="grid grid-cols-7 gap-px bg-slate-200/70 dark:bg-white/10">
              {grid.map((day) => {
                const events = byDay.get(day) ?? [];
                const selected = day === selectedDay;
                const outside = monthOf(day) !== month;
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => pickDay(day)}
                    aria-pressed={selected}
                    aria-label={`${dayLabel(day, today)}: ${events.length === 1 ? "1 retorno" : `${events.length} retornos`}`}
                    className={`flex min-h-14 min-w-0 cursor-pointer flex-col gap-1 p-1 text-left align-top transition-colors sm:min-h-[104px] sm:p-1.5 ${selected ? "bg-[#eef2ff] ring-2 ring-inset ring-[#002187] dark:bg-[#0d2468] dark:ring-[#C4D600]" : "bg-white hover:bg-slate-50 dark:bg-[#07194f] dark:hover:bg-[#0a2060]"}`}
                  >
                    <span className={`grid h-6 w-6 shrink-0 place-items-center self-center rounded-full text-xs font-semibold tabular-nums sm:self-start ${day === today ? "bg-[#F7915E] text-[#051647]" : outside ? "text-slate-300 dark:text-slate-600" : "text-slate-700 dark:text-slate-200"}`}>{Number(day.slice(8))}</span>
                    <span className="flex flex-wrap justify-center gap-0.5 sm:hidden">
                      {events.slice(0, 4).map((item) => <span key={item.id} className={`h-1.5 w-1.5 rounded-full ${dotTone(item)}`} />)}
                    </span>
                    <span className="hidden w-full min-w-0 flex-col gap-0.5 sm:flex">
                      {events.slice(0, MAX_CHIPS).map((item) => (
                        <span key={item.id} title={`${timeLabel(item.dueAt)} ${phoneDisplay.name(item.customerName)}${item.note ? ` · ${item.note}` : ""}`} className={`block truncate rounded-md px-1.5 py-0.5 text-[11px] font-medium ${chipTone(item)}`}>
                          <span className="font-bold tabular-nums">{timeLabel(item.dueAt)}</span> {phoneDisplay.name(item.customerName)}
                        </span>
                      ))}
                      {events.length > MAX_CHIPS && <span className="px-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">+{events.length - MAX_CHIPS} mais</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <section aria-label="Retornos do dia" className={`${cardClass} p-4`}>
            <h3 className="text-sm font-bold text-[#051647] dark:text-white">{dayLabel(selectedDay, today)}</h3>
            <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">{dayItems.length === 0 ? "Nenhum retorno neste dia." : dayItems.length === 1 ? "1 retorno" : `${dayItems.length} retornos`}</p>
            {dayItems.length > 0 && <ul className="space-y-2">{dayItems.map(renderItem)}</ul>}
            {canWrite && selectedDay >= today && (
              <button type="button" onClick={() => setPicking(true)} className="mt-3 inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 text-xs font-semibold text-slate-600 hover:border-[#002187] hover:text-[#002187] dark:border-white/20 dark:text-slate-300 dark:hover:border-[#C4D600] dark:hover:text-[#C4D600]">
                <Plus className="h-3.5 w-3.5" />Agendar neste dia
              </button>
            )}
          </section>
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon={CalendarDays} title="Nenhum retorno encontrado" text={search.trim() ? "Nenhum retorno combina com a busca." : "Não há retornos neste período com os filtros escolhidos."} />
      ) : (
        <div className={`space-y-4 transition-opacity ${loading ? "opacity-60" : ""}`}>
          {[...byDay].map(([day, events]) => (
            <section key={day} className={`${cardClass} p-4`}>
              <h3 className="mb-3 flex items-center justify-between gap-2 text-sm font-bold text-[#051647] dark:text-white">
                {dayLabel(day, today)}{day.slice(0, 4) !== today.slice(0, 4) ? ` de ${day.slice(0, 4)}` : ""}
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300">{events.length}</span>
              </h3>
              <ul className="grid gap-2 lg:grid-cols-2">{events.map(renderItem)}</ul>
            </section>
          ))}
        </div>
      )}

      {picking && <AgendaCustomerDialog onClose={() => setPicking(false)} onPick={(customer) => { setPicking(false); setTarget(customer); }} />}
      {target && (
        <FollowUpDialog
          conversationId={target.conversationId}
          customerName={target.name}
          followUp={target.followUp}
          initialDay={view === "calendar" && selectedDay >= today ? selectedDay : undefined}
          onClose={() => setTarget(null)}
          onSaved={() => {
            toast.success(target.followUp ? "Retorno reagendado" : "Retorno agendado");
            setTarget(null);
            void load(true);
          }}
        />
      )}
      {cancelling && (
        <ConfirmDialog
          title="Cancelar retorno?"
          description={`O retorno de ${phoneDisplay.name(cancelling.customerName)} em ${formatBr(cancelling.dueAt)} sai da agenda e não gera aviso.`}
          confirmLabel="Cancelar retorno"
          cancelLabel="Voltar"
          variant="destructive"
          onConfirm={async () => { await finish(cancelling, "CANCELLED"); setCancelling(null); }}
          onClose={() => setCancelling(null)}
        />
      )}
    </div>
  );
}
