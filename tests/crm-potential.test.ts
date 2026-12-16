import { describe, expect, it } from "vitest";
import { classifyOrders, phoneKey, projectScenario, scenarioPreset, shareOf, upliftOf, type CrmPotential, type PotentialOrder } from "@/lib/inteligencia/crm-potential";

const order = (over: Partial<PotentialOrder> = {}): PotentialOrder => ({ day: "2026-12-10", amount: 1000, firstSeen: null, phone: "6299990001", cpf: null, recurring: true, ...over });
const touch = (campaignId: string, sentAt: string, over = {}) => ({ campaignId, sentAt: new Date(sentAt), phone: "6299990001", cpf: null, ...over });
const data: CrmPotential = {
  from: "2026-11-16", to: "2026-12-15", updatedAt: "", historySince: null,
  current: { revenue: 8_120_000, orders: 6000, campaign: 341_000, conversation: 398_000, recurring: 5_400_000 },
  previous: { revenue: 0, orders: 0, campaign: 0, conversation: 0, recurring: 0 },
  weeks: [], messages: { attempted: 54_000, delivered: 44_000, read: 24_000, replied: 2000, failed: 7600 },
  reachable: 336_000, reached: 47_000, messageCost: 0.34, uplift: null, campaigns: [],
};

describe("origem do pedido", () => {
  it("telefone com 55 e nono dígito vira a mesma chave", () => {
    expect(phoneKey("5562999990001")).toBe("6299990001");
    expect(phoneKey("(62) 9999-0001")).toBe("6299990001");
    expect(phoneKey("99990001")).toBeNull();
  });

  it("fica com a última campanha dentro da janela e ignora envio posterior à compra", () => {
    const touches = [touch("a", "2026-12-05T12:00:00Z"), touch("b", "2026-12-08T12:00:00Z"), touch("c", "2026-12-11T12:00:00Z"), touch("velha", "2026-11-20T12:00:00Z")];
    expect(classifyOrders([order()], touches, [], () => 7)[0].campaignId).toBe("b");
    expect(classifyOrders([order()], [touches[3]], [], () => 7)[0].campaignId).toBeNull();
    expect(classifyOrders([order()], [touches[3]], [], () => 30)[0].campaignId).toBe("velha");
  });

  it("acha pelo CPF quando o telefone mudou", () => {
    expect(classifyOrders([order({ phone: null, cpf: "1" })], [touch("a", "2026-12-09T12:00:00Z", { phone: null, cpf: "1" })], [], () => 7)[0].campaignId).toBe("a");
  });

  it("conversa vale nos 30 dias até a compra, nunca depois", () => {
    const at = (day: string) => classifyOrders([order()], [], [{ phone: "6299990001", cpf: null, days: [day] }], () => 7)[0].conversation;
    expect(at("2026-11-10")).toBe(true);
    expect(at("2026-11-09")).toBe(false);
    expect(at("2026-12-11")).toBe(false);
  });

  it("pedido com campanha e conversa é contado uma vez só", () => {
    const share = shareOf([order(), order({ recurring: false }), order({ day: "2026-12-20" })], [{ campaignId: "a", conversation: true }, { campaignId: null, conversation: true }, { campaignId: "a", conversation: true }], "2026-12-01", "2026-12-15");
    expect(share).toEqual({ revenue: 2000, orders: 2, campaign: 1000, conversation: 1000, recurring: 1000 });
  });
});

describe("projeção", () => {
  it("cenários crescem a partir do resultado real", () => {
    const realista = projectScenario(scenarioPreset("realista", data), data);
    const otimista = projectScenario(scenarioPreset("otimista", data), data);
    expect(realista.campaignShare).toBeGreaterThan(0.07);
    expect(realista.campaignShare).toBeLessThan(0.09);
    expect(otimista.campaignShare).toBeGreaterThan(0.12);
    expect(otimista.campaignShare).toBeLessThan(0.15);
    expect(realista.whatsappShare).toBeLessThan(otimista.whatsappShare);
  });

  it("campanha não passa do que os recorrentes compram e WhatsApp não passa de 100%", () => {
    const result = projectScenario({ messages: 5_000_000, perMessage: 50, conversationFactor: 50 }, data);
    expect(result.campaignRevenue).toBe(data.current.recurring);
    expect(result.whatsappShare).toBe(1);
  });

  it("sem faturamento não divide por zero", () => {
    expect(projectScenario({ messages: 1, perMessage: 1, conversationFactor: 1 }, { ...data, current: data.previous }).campaignShare).toBe(0);
  });

  it("venda a mais é uma faixa e exige amostra mínima", () => {
    expect(upliftOf({ after: 10, justBefore: 1, monthBefore: 1 })).toBeNull();
    expect(upliftOf({ after: 200, justBefore: 160, monthBefore: 100 })).toEqual({ low: expect.closeTo(0.2), high: 0.5 });
    expect(upliftOf({ after: 100, justBefore: 150, monthBefore: 80 })?.low).toBe(0);
  });
});
