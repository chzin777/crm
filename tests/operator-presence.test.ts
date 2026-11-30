import { describe, expect, it } from "vitest";
import {
  effectivePresence, heartbeatIntervalMs, resolveInactivitySeconds, shouldAutoOffline, signWithName, splitInactivitySeconds, statusAfterActivity, toInactivitySeconds,
} from "@/lib/chat/presence-status";

const now = new Date("2026-11-23T12:00:00Z").getTime();
const ago = (minutes: number) => new Date(now - minutes * 60 * 1000);

describe("presença do operador", () => {
  it("mostra a escolha enquanto o CRM está aberto e Offline sem sinal", () => {
    expect(effectivePresence({ presenceStatus: "ONLINE", lastSeenAt: ago(1) }, now)).toBe("ONLINE");
    expect(effectivePresence({ presenceStatus: "AWAY", lastSeenAt: ago(1) }, now)).toBe("AWAY");
    expect(effectivePresence({ presenceStatus: "ONLINE", paused: true, lastSeenAt: ago(1) }, now)).toBe("AWAY");
    expect(effectivePresence({ presenceStatus: "ONLINE", lastSeenAt: ago(5) }, now)).toBe("OFFLINE");
    expect(effectivePresence({ presenceStatus: "OFFLINE", lastSeenAt: ago(0) }, now)).toBe("OFFLINE");
    expect(effectivePresence(null, now)).toBe("OFFLINE");
  });

  it("Offline automático só para Online (ou Ausente automático) inativo além do limite em segundos", () => {
    expect(shouldAutoOffline({ presenceStatus: "ONLINE", lastActivityAt: ago(16) }, 900, now)).toBe(true);
    expect(shouldAutoOffline({ presenceStatus: "ONLINE", lastActivityAt: ago(14) }, 900, now)).toBe(false);
    expect(shouldAutoOffline({ presenceStatus: "ONLINE", lastActivityAt: new Date(now - 11_000) }, 10, now)).toBe(true);
    expect(shouldAutoOffline({ presenceStatus: "ONLINE", lastActivityAt: ago(60) }, 0, now)).toBe(false);
    expect(shouldAutoOffline({ presenceStatus: "AWAY", awayAuto: true, lastActivityAt: ago(60) }, 900, now)).toBe(true);
    expect(shouldAutoOffline({ presenceStatus: "AWAY", awayAuto: false, lastActivityAt: ago(60) }, 900, now)).toBe(false);
    expect(shouldAutoOffline({ presenceStatus: "OFFLINE", lastActivityAt: ago(60) }, 900, now)).toBe(false);
    expect(shouldAutoOffline({ presenceStatus: "ONLINE", lastActivityAt: null }, 900, now)).toBe(false);
  });

  it("atividade volta a Online só quem saiu por inatividade; escolha manual fica", () => {
    expect(statusAfterActivity({ presenceStatus: "OFFLINE", awayAuto: true })).toBe("ONLINE");
    expect(statusAfterActivity({ presenceStatus: "AWAY", awayAuto: true })).toBe("ONLINE");
    expect(statusAfterActivity({ presenceStatus: "OFFLINE", awayAuto: false })).toBe("OFFLINE");
    expect(statusAfterActivity({ presenceStatus: "AWAY", awayAuto: false })).toBe("AWAY");
    expect(statusAfterActivity({ presenceStatus: "ONLINE", awayAuto: false })).toBe("ONLINE");
  });
});

describe("tempo de inatividade configurado pelo admin", () => {
  it("converte segundos, minutos e horas para segundos", () => {
    expect(toInactivitySeconds("45", "seconds")).toBe(45);
    expect(toInactivitySeconds("15", "minutes")).toBe(900);
    expect(toInactivitySeconds("2", "hours")).toBe(7200);
    expect(toInactivitySeconds("1,5", "minutes")).toBe(90);
    expect(toInactivitySeconds(0, "minutes")).toBe(0);
  });

  it("recusa abaixo de 10 s, acima de 24 h, negativo e vazio", () => {
    expect(toInactivitySeconds("9", "seconds")).toBeNull();
    expect(toInactivitySeconds("10", "seconds")).toBe(10);
    expect(toInactivitySeconds("25", "hours")).toBeNull();
    expect(toInactivitySeconds("-1", "minutes")).toBeNull();
    expect(toInactivitySeconds("", "minutes")).toBeNull();
    expect(toInactivitySeconds("abc", "seconds")).toBeNull();
  });

  it("reabre na maior unidade exata e lê a configuração antiga em minutos", () => {
    expect(splitInactivitySeconds(900)).toEqual({ value: 15, unit: "minutes" });
    expect(splitInactivitySeconds(7200)).toEqual({ value: 2, unit: "hours" });
    expect(splitInactivitySeconds(45)).toEqual({ value: 45, unit: "seconds" });
    expect(resolveInactivitySeconds({})).toBe(900);
    expect(resolveInactivitySeconds({ operatorAutoAwayMinutes: "30" })).toBe(1800);
    expect(resolveInactivitySeconds({ operatorAutoAwayMinutes: "30", operatorInactivitySeconds: 20 })).toBe(20);
    expect(resolveInactivitySeconds({ operatorInactivitySeconds: 5 })).toBe(900);
    expect(resolveInactivitySeconds({ operatorInactivitySeconds: 0 })).toBe(0);
  });

  it("heartbeat do navegador: 20 s, metade do limite quando curto, nunca abaixo de 5 s", () => {
    expect(heartbeatIntervalMs(900)).toBe(20_000);
    expect(heartbeatIntervalMs(30)).toBe(15_000);
    expect(heartbeatIntervalMs(10)).toBe(5_000);
  });
});

describe("assinatura do atendente", () => {
  it("prefixa em negrito sem duplicar", () => {
    expect(signWithName("Olá!", "Ana Souza")).toBe("*Ana Souza:*\nOlá!");
    expect(signWithName("*Ana Souza:*\nOlá!", "Ana Souza")).toBe("*Ana Souza:*\nOlá!");
    expect(signWithName("", "Ana")).toBe("");
  });
});
