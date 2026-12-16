import { addDays, brDay } from "@/lib/br-time";

export const AGENDA_STATUSES = ["pending", "overdue", "completed", "cancelled", "all"] as const;
export type AgendaStatus = (typeof AGENDA_STATUSES)[number];
export const AGENDA_LIMIT = 1000;

export type AgendaItem = {
  id: string;
  conversationId: string;
  customerName: string;
  phone: string;
  dueAt: string;
  note: string;
  status: "PENDING" | "COMPLETED" | "CANCELLED";
  completedAt: string | null;
  userName: string;
  mine: boolean;
  /** Conversa ainda visível para quem consulta (pode ter sido transferida para outra equipe). */
  canOpen: boolean;
};

export type AgendaPayload = {
  items: AgendaItem[];
  truncated: boolean;
  summary: { overdue: number; today: number; next7: number; completedMonth: number };
  canWrite: boolean;
  /** Vazio para quem só vê a própria agenda. */
  members: { id: string; name: string }[];
  canSeeTeam: boolean;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** AAAA-MM-DD que existe no calendário (2026-02-31 não vale). */
export const isDay = (value: string | null | undefined): value is string => {
  if (!value || !DAY.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export const monthOf = (day: string) => day.slice(0, 7);

export function shiftMonth(month: string, delta: number) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + delta, 1, 12)).toISOString().slice(0, 7);
}

export const monthRange = (month: string) => ({ from: `${month}-01`, to: addDays(`${shiftMonth(month, 1)}-01`, -1) });

/** Semanas completas (domingo a sábado) que cobrem o mês. */
export function monthGrid(month: string): string[] {
  const { from, to } = monthRange(month);
  const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
  const start = addDays(from, -weekday(from));
  const end = addDays(to, 6 - weekday(to));
  const days: string[] = [];
  for (let day = start; day <= end; day = addDays(day, 1)) days.push(day);
  return days;
}

export const isOverdue = (item: Pick<AgendaItem, "status" | "dueAt">, now = Date.now()) => item.status === "PENDING" && new Date(item.dueAt).getTime() <= now;

/** Agrupa pelo dia de Brasília, mantendo a ordem recebida. */
export function groupByDay<T extends { dueAt: string }>(items: T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const day = brDay(new Date(item.dueAt));
    const group = groups.get(day);
    if (group) group.push(item);
    else groups.set(day, [item]);
  }
  return groups;
}
