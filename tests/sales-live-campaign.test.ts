import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { orderCampaign, type CampaignTouch } from "@/lib/sales-live/campaign";
import { buildOrders } from "@/lib/sales-live/feed";

const names: Record<string, string> = { bf: "Black Friday", dia: "Dia dos Pais" };
const catalog = { windowOf: (id: string) => (id === "dia" ? 3 : 7), nameOf: (id: string) => names[id] };
const touch = (campaignId: string, iso: string, phone: string | null = "6299998888", cpf: string | null = null): CampaignTouch => ({ campaignId, sentAt: new Date(iso), phone, cpf });
const sale = (saleDay: string, placedAt: string | null = null, phones = ["6299998888"], cpfs: string[] = []) => ({ saleDay, placedAt: placedAt ? new Date(placedAt) : null, phones, cpfs });

describe("selo de campanha no feed de /vendas/ao-vivo", () => {
  it("cliente recebeu (e respondeu) a Black Friday e comprou dentro da janela: mostra o nome da campanha", () => {
    expect(orderCampaign(sale("2026-11-28", "2026-11-28T15:00:00-03:00"), [touch("bf", "2026-11-27T10:00:00-03:00")], catalog)).toBe("Black Friday");
  });

  it("casa também pelo CPF do cadastro que recebeu o envio", () => {
    expect(orderCampaign(sale("2026-11-28", null, [], ["12345678909"]), [touch("bf", "2026-11-27T10:00:00-03:00", null, "12345678909")], catalog)).toBe("Black Friday");
  });

  it("sem envio, envio de outro cliente, fora da janela ou compra antes da mensagem: sem selo", () => {
    expect(orderCampaign(sale("2026-11-28"), [], catalog)).toBeNull();
    expect(orderCampaign(sale("2026-11-28"), [touch("bf", "2026-11-27T10:00:00-03:00", "6211112222")], catalog)).toBeNull();
    expect(orderCampaign(sale("2026-12-20"), [touch("bf", "2026-11-27T10:00:00-03:00")], catalog)).toBeNull();
    expect(orderCampaign(sale("2026-11-27", "2026-11-27T09:00:00-03:00"), [touch("bf", "2026-11-27T10:00:00-03:00")], catalog)).toBeNull();
  });

  it("último envio vale (last-touch), follow-up conta como a campanha e janela própria é respeitada", () => {
    const touches = [touch("bf", "2026-11-20T10:00:00-03:00"), touch("dia", "2026-11-25T10:00:00-03:00")];
    expect(orderCampaign(sale("2026-11-26"), touches, catalog)).toBe("Dia dos Pais");
    // Janela da "dia" é 3 dias: em 29/11 já passou, vale a Black Friday (7 dias).
    expect(orderCampaign(sale("2026-11-29"), [touch("bf", "2026-11-23T10:00:00-03:00"), touch("dia", "2026-11-25T10:00:00-03:00")], catalog)).toBe("Black Friday");
    expect(orderCampaign(sale("2026-11-27"), [touch("followup:bf", "2026-11-21T10:00:00-03:00")], catalog)).toBe("Black Friday");
  });

  it("campanha sem nome (excluída ou envio em massa) não vira selo vazio", () => {
    expect(orderCampaign(sale("2026-11-28"), [touch("bulk:123", "2026-11-27T10:00:00-03:00")], catalog)).toBeNull();
  });

  it("pedido do feed leva o nome da campanha; sem campanha fica null", () => {
    const items = [{ id: "1", store: "13", order: "900", time: "10:00", seller: null, brand: "Ray-Ban", description: null, category: "SOL", quantity: 1, amount: 500 }];
    expect(buildOrders(items, "2026-11-28", { storeLabel: (store) => store, campaignOf: () => "Black Friday" })[0].campaign).toBe("Black Friday");
    expect(buildOrders(items, "2026-11-28", { storeLabel: (store) => store })[0].campaign).toBeNull();
  });

  it("card só mostra o selo quando há campanha", () => {
    const source = readFileSync("app/vendas/ao-vivo/page.tsx", "utf8");
    expect(source).toContain("{order.campaign && <CampaignTag name={order.campaign} />}");
  });
});
