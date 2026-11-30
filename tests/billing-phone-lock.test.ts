import { describe, it, expect } from "vitest";
import {
  planCampaign,
  summarizePlan,
  normalizeBillingPhone,
  groupCustomers,
  type Receivable,
  type StageRule,
  type BillingFilters,
} from "@/lib/billing/rules";

describe("Trava anti-duplicidade estrita por telefone normalizado", () => {
  const TODAY = "2026-11-30";
  const NOW = new Date("2026-11-30T15:00:00Z");
  const stage1: StageRule = { callNumber: 1, daysOverdue: 1, minIntervalDays: 0 };
  const stage2: StageRule = { callNumber: 2, daysOverdue: 15, minIntervalDays: 7 };
  const filters: BillingFilters = { dueFrom: "2026-01-01", dueTo: "2026-12-31", stage: "any", stores: [] };
  const emptyLookup = () => undefined;
  const baseReceivable = (patch: Partial<Receivable>): Receivable => ({
    id: "tit-1",
    cpf: "11122233344",
    name: "Cliente Teste",
    mobile: "62999998888",
    phone: "",
    storeCode: "01",
    store: "Loja Centro",
    due: "2026-11-10",
    amount: 150,
    paid: null,
    number: "TIT-001",
    installment: "1",
    invoice: "NF-001",
    issuedAt: null,
    position: "ABERTO",
    ...patch,
  });

  it("normaliza telefone para formato canônico 55+DDD+numero", () => {
    expect(normalizeBillingPhone("(62) 99999-8888")).toBe("5562999998888");
    expect(normalizeBillingPhone("+55 (62) 98888-7777")).toBe("5562988887777");
    expect(normalizeBillingPhone("5562999998888")).toBe("5562999998888");
    expect(normalizeBillingPhone("123")).toBeNull();
    expect(normalizeBillingPhone(null)).toBeNull();
  });

  it("bloqueia o mesmo telefone aparecendo em 2 títulos/clientes diferentes na mesma campanha", () => {
    const t1 = baseReceivable({
      id: "tit-1",
      cpf: "11122233344",
      mobile: "(62) 99999-8888",
      number: "TIT-001",
    });
    const t2 = baseReceivable({
      id: "tit-2",
      cpf: "99988877766", // outro CPF com o mesmo número
      mobile: "+55 62 99999-8888",
      number: "TIT-002",
    });

    const groups = groupCustomers([t1, t2], filters, TODAY, emptyLookup);
    expect(groups).toHaveLength(2);

    const plan = planCampaign(groups, stage1, NOW);
    expect(plan).toHaveLength(2);

    expect(plan[0].status).toBe("eligible");
    expect(plan[0].phone).toBe("5562999998888");

    expect(plan[1].status).toBe("ignored_duplicate");
    expect(plan[1].reason).toContain("skipped_duplicate_phone_call");
    expect(plan[1].phone).toBe("5562999998888");

    const summary = summarizePlan(plan);
    expect(summary.eligible).toBe(1);
    expect(summary.duplicatePhone).toBe(1);
    expect(summary.found).toBe(2);
  });

  it("bloqueia telefone que já recebeu a mesma chamada em campanha anterior", () => {
    const t1 = baseReceivable({
      id: "tit-10",
      cpf: "33344455566",
      mobile: "62991234567",
    });

    const groups = groupCustomers([t1], filters, TODAY, emptyLookup);
    const alreadyCalled = new Set<string>(["5562991234567"]);
    const plan = planCampaign(groups, stage1, NOW, { alreadyCalledPhones: alreadyCalled });

    expect(plan).toHaveLength(1);
    expect(plan[0].status).toBe("ignored_duplicate");
    expect(plan[0].reason).toContain("skipped_duplicate_phone_call");

    const summary = summarizePlan(plan);
    expect(summary.eligible).toBe(0);
    expect(summary.duplicatePhone).toBe(1);
  });

  it("permite o mesmo telefone para chamadas diferentes de régua", () => {
    const t1 = baseReceivable({
      id: "tit-20",
      cpf: "44455566677",
      mobile: "62991112222",
    });

    const groups = groupCustomers([t1], filters, TODAY, emptyLookup);
    // Chamada 2 sem nenhum número já chamado na etapa 2
    const plan = planCampaign(groups, stage2, NOW, { allowSkip: true, alreadyCalledPhones: new Set() });

    expect(plan).toHaveLength(1);
    expect(plan[0].status).toBe("eligible");
    expect(plan[0].phone).toBe("5562991112222");
  });
});
