/**
 * "Digitando" do cliente, vindo do evento de presença da Evolution.
 * Fica só em memória: é um sinal de segundos, não um dado a guardar.
 */

type Presence = { state: "composing" | "recording"; at: number };

// O WhatsApp manda "paused" quando o cliente para, mas o aviso pode se perder: expira sozinho.
const TTL_MS = 12_000;

const globalPresence = globalThis as unknown as { __crmPresence?: Map<string, Presence> };
const store = (globalPresence.__crmPresence ??= new Map<string, Presence>());

const digits = (phone: string) => phone.replace(/\D/g, "");

export function setPresence(phone: string, state: string) {
  const key = digits(phone);
  if (!key) return;
  if (state === "composing" || state === "recording") store.set(key, { state, at: Date.now() });
  else store.delete(key);
}

export function getPresence(phone: string): Presence["state"] | null {
  const key = digits(phone);
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > TTL_MS) {
    store.delete(key);
    return null;
  }
  return entry.state;
}
