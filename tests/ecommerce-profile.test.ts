import { describe, expect, it } from "vitest";
import { creditStatus } from "@/lib/ecommerce-profile-credit";
import type { InstallmentItem } from "@/lib/ai/installments";

const item = (patch: Partial<InstallmentItem>): InstallmentItem => ({ numero: "1", parcela: "1", vencimento: "2026-12-01", valor: 100, posicao: "Aberto", pagamento: null, valorPago: null, tipo: "Carnê", ...patch });
const lookup = (items: InstallmentItem[]) => ({ status: "ok" as const, found: true, name: "Maria", items });

describe("situação do crediário para o painel da loja", () => {
  it("parcela vencida em aberto = inadimplente, com os dias da mais antiga", () => {
    expect(creditStatus(lookup([item({}), item({ parcela: "2", vencimento: "2026-12-10" }), item({ parcela: "3", vencimento: "2027-01-10" })]), "2026-12-16"))
      .toEqual({ status: "late", lateInstallments: 2, daysLate: 15, openInstallments: 3 });
  });
  it("parcela que vence hoje não é atraso", () => {
    expect(creditStatus(lookup([item({ vencimento: "2026-12-16" })]), "2026-12-16").status).toBe("ok");
  });
  it("sem parcelas = nunca usou o crediário; VMSet fora do ar não vira adimplente", () => {
    expect(creditStatus(lookup([]), "2026-12-16").status).toBe("none");
    expect(creditStatus({ status: "unavailable" }).status).toBe("unavailable");
  });
});
