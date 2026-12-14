/**
 * Limites do plano do Resend (grátis: 3.000/mês e 100/dia; aqui o padrão é 1.000/mês, ajustável por env).
 * Puro: o cálculo de uso fica em lib/email-marketing/server.ts.
 */
const envInt = (name: string, fallback: number) => {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
};

export function emailLimits() {
  return {
    monthly: envInt("EMAIL_MONTHLY_LIMIT", 1000),
    daily: envInt("EMAIL_DAILY_LIMIT", 100),
    /** Guardados para os e-mails do sistema (recuperar senha, convites): a campanha nunca usa. */
    reserve: envInt("EMAIL_SYSTEM_RESERVE", 20),
  };
}

export type EmailUsage = {
  monthly: number;
  daily: number;
  reserve: number;
  sentMonth: number;
  sentToday: number;
  /** Quanto as campanhas ainda podem mandar agora (mínimo entre o dia e o mês, já sem a reserva). */
  available: number;
  availableMonth: number;
  availableToday: number;
  /** Início do próximo mês (UTC), quando a cota mensal renova. */
  monthResetsAt: string;
  dayResetsAt: string;
};

/** Cota em UTC (é como o Resend conta). */
export function usageWindow(now = new Date()) {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const nextDay = new Date(dayStart.getTime() + 86_400_000);
  return { monthStart, nextMonth, dayStart, nextDay };
}

export function computeUsage(sentMonth: number, sentToday: number, now = new Date()): EmailUsage {
  const limits = emailLimits();
  const { nextMonth, nextDay } = usageWindow(now);
  const availableMonth = Math.max(0, limits.monthly - limits.reserve - sentMonth);
  const availableToday = Math.max(0, limits.daily - sentToday);
  return {
    ...limits,
    sentMonth,
    sentToday,
    availableMonth,
    availableToday,
    available: Math.min(availableMonth, availableToday),
    monthResetsAt: nextMonth.toISOString(),
    dayResetsAt: nextDay.toISOString(),
  };
}

/** Dias (aprox.) para mandar `pending` e-mails respeitando os limites diário e mensal a partir de agora. */
export function estimateDays(pending: number, usage: EmailUsage, now = new Date()) {
  if (pending <= 0) return 0;
  const perMonth = Math.max(0, usage.monthly - usage.reserve);
  if (usage.daily <= 0 || perMonth <= 0) return Infinity;
  let left = pending;
  let days = 0;
  let monthLeft = usage.availableMonth;
  let todayLeft = usage.availableToday;
  let cursor = new Date(now);
  while (left > 0 && days < 3660) {
    const send = Math.min(left, monthLeft, todayLeft);
    left -= send;
    monthLeft -= send;
    if (left <= 0) break;
    days += 1;
    const next = new Date(cursor.getTime() + 86_400_000);
    if (next.getUTCMonth() !== cursor.getUTCMonth()) monthLeft = perMonth;
    cursor = next;
    todayLeft = usage.daily;
  }
  return days + 1;
}
