/** Presença do operador (sem banco: usada no servidor e nas telas). */
export type PresenceStatus = "ONLINE" | "AWAY" | "OFFLINE";
export const PRESENCE_STATUSES: PresenceStatus[] = ["ONLINE", "AWAY", "OFFLINE"];

export const PRESENCE_LABELS: Record<PresenceStatus, string> = { ONLINE: "Online", AWAY: "Ausente / Pausa", OFFLINE: "Offline" };
export const PRESENCE_HINTS: Record<PresenceStatus, string> = {
  ONLINE: "Recebe novos atendimentos da fila e do rodízio",
  AWAY: "Não recebe novos; continua com os atendimentos atuais",
  OFFLINE: "Fora do atendimento",
};
/** Cor da bolinha (paleta oficial: verde elétrico, laranja e cinza). */
export const PRESENCE_DOT: Record<PresenceStatus, string> = { ONLINE: "bg-[#C4D600]", AWAY: "bg-[#F7915E]", OFFLINE: "bg-slate-300 dark:bg-slate-600" };

/** Tela do CRM aberta há pouco (pulso do /chat ou interação): sem isso, a pessoa está offline de fato. */
const CONNECTED_MS = 2 * 60 * 1000;

export const parsePresence = (value: unknown): PresenceStatus => (value === "AWAY" || value === "OFFLINE" ? value : "ONLINE");

/** Status mostrado: a escolha do operador, rebaixada para Offline quando ele não está com o CRM aberto. */
export function effectivePresence(agent: { presenceStatus?: string | null; paused?: boolean | null; lastSeenAt?: Date | string | null; lastActivityAt?: Date | string | null } | null | undefined, now = Date.now()): PresenceStatus {
  if (!agent) return "OFFLINE";
  const chosen = agent.paused && parsePresence(agent.presenceStatus) === "ONLINE" ? "AWAY" : parsePresence(agent.presenceStatus);
  if (chosen === "OFFLINE") return "OFFLINE";
  const last = Math.max(agent.lastSeenAt ? new Date(agent.lastSeenAt).getTime() : 0, agent.lastActivityAt ? new Date(agent.lastActivityAt).getTime() : 0);
  return now - last < CONNECTED_MS ? chosen : "OFFLINE";
}

/** Tempo de inatividade (admin em /configuracoes): guardado em segundos; 0 desliga, senão de 10 s a 24 h. */
export type InactivityUnit = "seconds" | "minutes" | "hours";
export const INACTIVITY_UNIT_SECONDS: Record<InactivityUnit, number> = { seconds: 1, minutes: 60, hours: 3600 };
export const INACTIVITY_UNIT_LABELS: Record<InactivityUnit, string> = { seconds: "segundos", minutes: "minutos", hours: "horas" };
export const MIN_INACTIVITY_SECONDS = 10;
export const MAX_INACTIVITY_SECONDS = 24 * 3600;
export const DEFAULT_INACTIVITY_SECONDS = 15 * 60;

const isUnit = (value: unknown): value is InactivityUnit => value === "seconds" || value === "minutes" || value === "hours";

/** Valor + unidade → segundos (null quando inválido: fora de 10 s–24 h, negativo ou não numérico; 0 desliga). */
export function toInactivitySeconds(value: number | string, unit: InactivityUnit): number | null {
  const amount = typeof value === "number" ? value : Number(String(value).trim().replace(",", "."));
  if (String(value).trim() === "" || !Number.isFinite(amount) || amount < 0 || !isUnit(unit)) return null;
  const seconds = Math.round(amount * INACTIVITY_UNIT_SECONDS[unit]);
  if (seconds === 0) return 0;
  return seconds >= MIN_INACTIVITY_SECONDS && seconds <= MAX_INACTIVITY_SECONDS ? seconds : null;
}

/** Segundos → maior unidade exata (900 → 15 minutos; 7200 → 2 horas; 45 → 45 segundos) para mostrar no formulário. */
export function splitInactivitySeconds(seconds: number): { value: number; unit: InactivityUnit } {
  if (seconds > 0 && seconds % 3600 === 0) return { value: seconds / 3600, unit: "hours" };
  if (seconds > 0 && seconds % 60 === 0) return { value: seconds / 60, unit: "minutes" };
  return { value: Math.max(0, seconds), unit: "seconds" };
}

/** Configuração gravada → segundos. Antiga (`operatorAutoAwayMinutes`) continua valendo até o admin salvar a nova. */
export function resolveInactivitySeconds(settings: { operatorInactivitySeconds?: unknown; operatorAutoAwayMinutes?: unknown }): number {
  const valid = (seconds: number) => seconds === 0 || (seconds >= MIN_INACTIVITY_SECONDS && seconds <= MAX_INACTIVITY_SECONDS);
  const stored = settings.operatorInactivitySeconds;
  if (stored !== undefined && stored !== null && stored !== "") {
    const seconds = Math.round(Number(stored));
    if (Number.isFinite(seconds) && valid(seconds)) return seconds;
  }
  const legacy = settings.operatorAutoAwayMinutes;
  if (legacy !== undefined && legacy !== null && legacy !== "") {
    const seconds = Math.round(Number(legacy) * 60);
    if (Number.isFinite(seconds) && valid(seconds)) return seconds;
  }
  return DEFAULT_INACTIVITY_SECONDS;
}

type AgentClock = { presenceStatus: string; awayAuto?: boolean | null; lastActivityAt: Date | null };

/**
 * Varredura do servidor: Online (ou Ausente posto pelo próprio sistema) sem interação além do limite vai para Offline.
 * Ausente/Offline escolhido pela pessoa nunca é mexido. Sem atividade registrada ainda, nada muda.
 */
export function shouldAutoOffline(agent: AgentClock, seconds: number, now = Date.now()) {
  if (seconds <= 0 || !agent.lastActivityAt) return false;
  const status = parsePresence(agent.presenceStatus);
  if (status === "OFFLINE" || (status === "AWAY" && !agent.awayAuto)) return false;
  return now - agent.lastActivityAt.getTime() > seconds * 1000;
}

/** Interação real: quem saiu por inatividade (automático) volta a Online; escolha manual de Ausente/Offline fica. */
export function statusAfterActivity(agent: { presenceStatus: string; awayAuto?: boolean | null }): PresenceStatus {
  const status = parsePresence(agent.presenceStatus);
  return agent.awayAuto && status !== "ONLINE" ? "ONLINE" : status;
}

/** Intervalo do heartbeat de atividade no navegador: 20 s, menor quando o limite é curto (nunca abaixo de 5 s). */
export function heartbeatIntervalMs(inactivitySeconds: number) {
  if (inactivitySeconds <= 0) return 20_000;
  return Math.max(5_000, Math.min(20_000, Math.floor((inactivitySeconds * 1000) / 2)));
}

/** Assinatura do atendente no formato do WhatsApp (`*Nome:*` + quebra), sem duplicar se já estiver no texto. */
export function signWithName(text: string, name: string) {
  const clean = name.trim();
  if (!clean || !text.trim()) return text;
  const prefix = `*${clean}:*`;
  return text.trimStart().startsWith(prefix) ? text : `${prefix}\n${text}`;
}
