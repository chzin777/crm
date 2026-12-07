/** Leituras e respostas de um disparo por hora do dia (função pura, testada em tests/campaign-engagement.test.ts). */

/** Linha do SQL: hora null = total (ROLLUP) com a mediana do disparo inteiro. */
export type EngagementRow = { kind: "read" | "replied"; hour: number | null; total: number; medianMinutes: number | null };

export type CampaignEngagement = {
  hours: { hour: number; read: number; replied: number }[];
  read: number;
  replied: number;
  /** Mediana do tempo entre o envio e a leitura/resposta (minutos); null sem dados. */
  medianReadMinutes: number | null;
  medianReplyMinutes: number | null;
  /** Hora com mais respostas (ou leituras, sem respostas); null sem dados. */
  bestHour: number | null;
};

export function engagementByHour(rows: EngagementRow[]): CampaignEngagement {
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, read: 0, replied: 0 }));
  let read = 0;
  let replied = 0;
  let medianReadMinutes: number | null = null;
  let medianReplyMinutes: number | null = null;
  for (const row of rows) {
    const total = Number(row.total) || 0;
    const median = row.medianMinutes === null || !Number.isFinite(Number(row.medianMinutes)) ? null : Math.round(Number(row.medianMinutes));
    if (row.hour === null) {
      if (row.kind === "read") { read = total; medianReadMinutes = median; } else { replied = total; medianReplyMinutes = median; }
      continue;
    }
    const slot = hours[row.hour];
    if (!slot) continue;
    if (row.kind === "read") slot.read = total; else slot.replied = total;
  }
  const key = replied > 0 ? "replied" : "read";
  const best = hours.reduce<{ hour: number; value: number } | null>((top, slot) => (slot[key] > (top?.value ?? 0) ? { hour: slot.hour, value: slot[key] } : top), null);
  return { hours, read, replied, medianReadMinutes, medianReplyMinutes, bestHour: best?.hour ?? null };
}

/** "45 min", "3 h", "1 h 20 min", "2 dias". */
export function durationLabel(minutes: number | null) {
  if (minutes === null) return "—";
  if (minutes < 60) return `${Math.max(1, minutes)} min`;
  if (minutes < 48 * 60) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest >= 5 ? `${hours} h ${rest} min` : `${hours} h`;
  }
  return `${Math.round(minutes / 1440)} dias`;
}
