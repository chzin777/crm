import { summarizeInstallments, type InstallmentLookup } from "@/lib/ai/installments";

export type CreditStatus = {
  /** late = inadimplente; ok = adimplente; none = nunca usou o crediário; ambiguous = mais de um CPF no contato; unknown = sem CPF; unavailable = VMSet fora do ar */
  status: "late" | "ok" | "none" | "ambiguous" | "unknown" | "unavailable";
  lateInstallments: number;
  daysLate: number;
  openInstallments: number;
};

/** Situação do crediário a partir das parcelas do VMSet, sem expor valores. */
export function creditStatus(lookup: InstallmentLookup, today = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10)): CreditStatus {
  const empty = { lateInstallments: 0, daysLate: 0, openInstallments: 0 };
  if (lookup.status !== "ok") return { status: "unavailable", ...empty };
  if (!lookup.found || !lookup.items.length) return { status: "none", ...empty };
  const summary = summarizeInstallments(lookup.items, today);
  const oldest = summary.parcelasAbertas.find((item) => item.atrasada)?.vencimento;
  return {
    status: summary.atrasadas ? "late" : "ok",
    lateInstallments: summary.atrasadas,
    daysLate: oldest ? Math.max(0, Math.round((Date.parse(today) - Date.parse(oldest.slice(0, 10))) / 86_400_000)) : 0,
    openInstallments: summary.abertas,
  };
}
