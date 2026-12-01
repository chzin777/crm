import { describe, expect, it } from "vitest";
import { asksLabStatus, groupCustomerLab, labFactsForAi, lensStatus, relativeDay, type LabFactoryStatus, type VmsetLabItem } from "@/lib/unilentes/customer-lab";

const item = (patch: Partial<VmsetLabItem>): VmsetLabItem => ({
  id: "1", protocol: "79328A", labOrder: "5870079", situation: "Aberto", sentToLab: "2026-11-25T07:16:55", labDue: "2026-12-02T10:00:00",
  finishedAt: null, deliveredAt: null, order: "79328", issuedAt: "2026-11-24T17:11:19", store: "LJ 21", ...patch,
});
const factory = (patch: Partial<LabFactoryStatus>): LabFactoryStatus => ({
  situacao: "A", dataSaida: null, romaneioEmitido: false, dataRomaneio: null, horaRomaneio: null, prazoEntrega: "2026-12-02", horaEntrega: "10:00", ...patch,
});
const TODAY = "2026-12-01";

describe("lensStatus", () => {
  it("em produção com previsão da Unilentes", () => {
    const lens = lensStatus(item({}), factory({}), TODAY);
    expect(lens.stage).toBe("producao");
    expect(lens.detail).toContain("previsão 02/12 às 10:00");
    expect(lens.late).toBe(false);
  });

  it("marca atraso quando o prazo já passou", () => {
    expect(lensStatus(item({}), factory({ prazoEntrega: "2026-11-28" }), TODAY).late).toBe(true);
  });

  it("enviada pelo romaneio vira a caminho da loja", () => {
    const lens = lensStatus(item({}), factory({ dataSaida: "2026-11-26", romaneioEmitido: true, dataRomaneio: "2026-11-27", horaRomaneio: "08:25" }), TODAY);
    expect(lens.stage).toBe("a_caminho");
    expect(lens.detail).toBe("Enviada para a loja em 27/11 às 08:25");
  });

  it("produzido no VMSet = pronta na loja; entrega ao cliente encerra", () => {
    expect(lensStatus(item({ situation: "Produzido", finishedAt: "2026-11-27T09:53:37" }), factory({ romaneioEmitido: true }), TODAY).stage).toBe("na_loja");
    expect(lensStatus(item({ situation: "Produzido", deliveredAt: "2026-11-30T15:00:00" }), null, TODAY).stage).toBe("entregue");
  });

  it("cancelado na Unilentes e fallback só pelo VMSet", () => {
    expect(lensStatus(item({}), factory({ situacao: "C" }), TODAY).stage).toBe("cancelado");
    const lens = lensStatus(item({ labOrder: null }), null, TODAY);
    expect(lens.factory).toBe(false);
    expect(lens.detail).toContain("No laboratório");
  });
});

describe("groupCustomerLab", () => {
  it("agrupa por OS e resume pela lente mais atrasada", () => {
    const orders = groupCustomerLab(
      [
        item({ situation: "Produzido", finishedAt: "2026-11-27T09:53:37" }),
        item({ id: "2", protocol: "79328B", labOrder: "5870081" }),
        item({ id: "3", protocol: "163405A", labOrder: "5616873", order: "163405", issuedAt: "2026-07-10T13:50:49", situation: "Produzido", deliveredAt: "2026-07-15T20:17:00" }),
      ],
      new Map([["5870081", factory({})]]),
      TODAY,
    );
    expect(orders.map((order) => order.order)).toEqual(["79328", "163405"]);
    expect(orders[0].stage).toBe("producao");
    expect(orders[0].summary).toBe("1 de 2 prontas na loja, falta o restante");
    expect(orders[1].stage).toBe("entregue");
  });
});

describe("IA: pergunta e fatos do laboratório", () => {
  it("reconhece perguntas sobre o andamento do óculos", () => {
    for (const text of ["meu óculos já ficou pronto?", "Já chegou?", "quando posso buscar?", "qual a previsão de entrega", "e as lentes, chegaram?", "tá pronto?"]) expect(asksLabStatus(text)).toBe(true);
    for (const text of ["quero ver óculos de sol", "qual o endereço da loja", "tem ray-ban preto?", "bom dia"]) expect(asksLabStatus(text)).toBe(false);
  });

  it("datas relativas para a fala natural", () => {
    expect(relativeDay("2026-12-01", TODAY)).toBe("hoje");
    expect(relativeDay("2026-12-02", TODAY)).toBe("amanhã");
    expect(relativeDay("2026-12-04", TODAY)).toBe("sexta (04/12)");
    expect(relativeDay("2026-11-20", TODAY)).toBe("20/11");
  });

  const facts = (lenses: Array<[Partial<VmsetLabItem>, LabFactoryStatus | null]>) => {
    const factories = new Map<string, LabFactoryStatus>();
    const items = lenses.map(([patch, status], index) => {
      const row = item({ id: String(index), protocol: `79328${"AB"[index]}`, labOrder: `58700${index}`, ...patch });
      if (status) factories.set(row.labOrder as string, status);
      return row;
    });
    return labFactsForAi(groupCustomerLab(items, factories, TODAY), TODAY);
  };

  it("parcial: uma lente na loja e a outra em produção com previsão amanhã", () => {
    const data = facts([[{ situation: "Produzido", finishedAt: "2026-11-27T09:53:37" }, null], [{}, factory({})]]);
    expect(data.os_em_andamento[0].cenario).toBe("parcial_ainda_nao_pode_retirar");
    expect(data.os_em_andamento[0].lentes.map((lens) => [lens.lente, lens.etapa, lens.previsao_chegada])).toEqual([["A", "Pronta na loja", null], ["B", "Em produção", "amanhã"]]);
  });

  it("tudo pronto aguardando retirada, já entregue e sem OS", () => {
    expect(facts([[{ situation: "Produzido", finishedAt: "2026-11-30T10:00:00" }, null], [{ situation: "Produzido", finishedAt: "2026-11-30T10:00:00" }, null]]).os_em_andamento[0].cenario).toBe("tudo_pronto_aguardando_retirada");
    const delivered = facts([[{ situation: "Produzido", deliveredAt: "2026-11-30T15:00:00" }, null]]);
    expect(delivered.os_em_andamento).toEqual([]);
    expect(delivered.ultima_os_entregue).toEqual({ os: "79328", entregue: "ontem" });
    expect(labFactsForAi([], TODAY)).toEqual({ hoje: TODAY, os_em_andamento: [], ultima_os_entregue: null });
  });
});
