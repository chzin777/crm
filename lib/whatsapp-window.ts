/** Janela de atendimento do WhatsApp Cloud API: mensagem livre só até 24h depois da última mensagem do cliente. */
export const WHATSAPP_WINDOW_MS = 24 * 60 * 60 * 1000;

export function insideWindow(lastInboundAt: string | Date | null | undefined, now = Date.now()) {
  if (!lastInboundAt) return false;
  const time = new Date(lastInboundAt).getTime();
  return Number.isFinite(time) && now - time < WHATSAPP_WINDOW_MS;
}

/** Separa os destinatários entre dentro (livre ou modelo) e fora (só modelo) da janela de 24h. */
export function splitByWindow<T extends { lastInboundAt?: string | Date | null }>(items: T[], now = Date.now()) {
  const inside: T[] = [];
  const outside: T[] = [];
  for (const item of items) (insideWindow(item.lastInboundAt, now) ? inside : outside).push(item);
  return { inside, outside };
}
