import { describe, expect, it } from "vitest";
import { crmContactOrders } from "@/lib/sales-live/crm-contact";

const order = (key: string, saleDay: string, phones = ["6299998888"], cpfs: string[] = []) => ({ key, saleDay, phones, cpfs });

describe("venda de cliente atendido no WhatsApp", () => {
  it("vale só a conversa dos 30 dias até o dia da venda", () => {
    const contacts = [{ pkey: "6299998888", cpf: "12345678901", conv: "c1", days: ["2026-12-10"] }];
    const matched = crmContactOrders([
      order("jan", "2026-01-15"), order("antes", "2026-12-09"), order("dia", "2026-12-10"), order("cpf", "2027-01-09", [], ["12345678901"]),
      order("depois", "2027-01-10"), order("outro", "2026-12-10", ["6200000000"]),
    ], contacts);
    expect([...matched]).toEqual([["dia", "c1"], ["cpf", "c1"]]);
  });

  it("telefone repetido em dois cadastros: basta um ter conversado", () => {
    const matched = crmContactOrders([order("a", "2026-12-10")], [
      { pkey: "6299998888", cpf: null, conv: "c1", days: ["2026-12-01"] }, { pkey: "6299998888", cpf: null, conv: "c2", days: ["2026-10-01"] },
    ]);
    expect(matched.get("a")).toBe("c1");
  });
});
