import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NPS_SEGMENTS, customerKind, isNpsSegment, rankAnswers, segmentOf, segmentWhere } from "@/lib/nps-segments";
import { funnelOf } from "@/lib/nps-funnel";

describe("recortes do NPS por gatilho", () => {
  it("atendimento (chat), 30 min após o pedido (automação) e 30 dias após a compra não se misturam", () => {
    expect(segmentOf({ surveyType: "ATENDIMENTO", source: "chat" })).toBe("atendimento");
    expect(segmentOf({ surveyType: "ATENDIMENTO", source: "automacao" })).toBe("pedido");
    expect(segmentOf({ surveyType: "PRODUTO_ADAPTACAO", source: "automacao" })).toBe("adaptacao");
    expect(segmentOf({ surveyType: "OUTRO", source: "chat" })).toBeNull();
    expect(segmentWhere("atendimento")).toEqual({ surveyType: "ATENDIMENTO", source: "chat" });
    expect(segmentWhere("pedido")).toEqual({ surveyType: "ATENDIMENTO", source: "automacao" });
    expect(segmentWhere("adaptacao")).toEqual({ surveyType: "PRODUTO_ADAPTACAO" });
    expect(segmentWhere("site")).toEqual({ surveyType: "ECOMMERCE" });
    expect(segmentOf({ surveyType: "ECOMMERCE", source: "automacao" })).toBe("site");
    expect(NPS_SEGMENTS.map((item) => item.id)).toEqual(["atendimento", "pedido", "adaptacao", "site"]);
    expect(isNpsSegment("pedido")).toBe(true);
    expect(isNpsSegment("todos")).toBe(false);
  });

  it("cliente x lead e ranking por resposta", () => {
    expect(customerKind({ purchases: 2 })).toBe("cliente");
    expect(customerKind({ purchases: 0, ecommercePurchases: 1 })).toBe("cliente");
    expect(customerKind({ purchases: 0 })).toBe("lead");
    const ranking = rankAnswers([{ score: 10, store: "Loja 1" }, { score: 4, store: "Loja 1" }, { score: 9, store: "Loja 2" }, { score: 8, store: null }], (row) => row.store);
    expect(ranking[0]).toMatchObject({ name: "Loja 1", count: 2, nps: 0 });
    expect(ranking[1]).toMatchObject({ name: "Loja 2", count: 1, nps: 100 });
  });

  it("funil de um recorte com motivos de falha", () => {
    const funnel = funnelOf([{ surveyType: "ATENDIMENTO", status: "read" }, { surveyType: "ATENDIMENTO", status: "failed", failureReason: "131026" }]);
    expect(funnel).toMatchObject({ sent: 2, delivered: 1, read: 1, failed: 1, failures: [{ reason: "131026", count: 1 }] });
  });

  it("tela /nps: abas por tipo de pesquisa, contexto da resposta e filtros", () => {
    const panel = readFileSync("components/NpsWhatsappPanel.tsx", "utf8");
    expect(panel).toContain('role="tablist" aria-label="Tipo de pesquisa NPS"');
    expect(panel).toContain("Lead (sem compra)");
    expect(panel).toContain('aria-label="Filtrar por faixa de nota"');
    expect(panel).toContain('aria-label="Loja"');
  });
});
