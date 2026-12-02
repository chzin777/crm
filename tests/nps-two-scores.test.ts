import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { customerScores, nextDispatchStatus, npsFromValues, npsFunnel, rankBy, scoreOf } from "@/lib/nps-funnel";

describe("funil de envio do NPS por pesquisa", () => {
  const rows = [
    { surveyType: "ATENDIMENTO", status: "read" },
    { surveyType: "ATENDIMENTO", status: "read" },
    { surveyType: "ATENDIMENTO", status: "delivered" },
    { surveyType: "ATENDIMENTO", status: "sent" },
    { surveyType: "ATENDIMENTO", status: "failed", failureReason: "131047: janela de 24 h fechada" },
    { surveyType: "PRODUTO_ADAPTACAO", status: "read" },
    { surveyType: "PRODUTO_ADAPTACAO", status: "failed", failureReason: "131026: número sem WhatsApp" },
    { surveyType: "PRODUTO_ADAPTACAO", status: "failed", failureReason: "131026: número sem WhatsApp" },
  ];
  const funnel = npsFunnel(rows);

  it("separa 30 min (Nota 1) e 30 dias (Nota 2) e soma o total", () => {
    const [note1, note2] = funnel.byType;
    expect(note1).toMatchObject({ type: "ATENDIMENTO", sent: 5, delivered: 3, read: 2, failed: 1, readRate: 40 });
    expect(note2).toMatchObject({ type: "PRODUTO_ADAPTACAO", sent: 3, delivered: 1, read: 1, failed: 2 });
    expect(funnel.total).toMatchObject({ sent: 8, delivered: 4, read: 3, failed: 3, readRate: 37.5 });
  });

  it("agrupa os motivos de falha por pesquisa", () => {
    expect(funnel.byType[1].failures).toEqual([expect.objectContaining({ key: "meta-131026", reason: "Não foi possível entregar no WhatsApp", code: 131026, count: 2 })]);
    expect(funnel.failures[0]).toMatchObject({ key: "meta-131026", reason: "Não foi possível entregar no WhatsApp", count: 2 });
  });

  it("status do webhook nunca retrocede e falha não apaga leitura", () => {
    expect(nextDispatchStatus("sent", "delivered")).toBe("delivered");
    expect(nextDispatchStatus("delivered", "read")).toBe("read");
    expect(nextDispatchStatus("read", "delivered")).toBeNull();
    expect(nextDispatchStatus("sent", "failed")).toBe("failed");
    expect(nextDispatchStatus("read", "failed")).toBeNull();
    expect(nextDispatchStatus("failed", "read")).toBeNull();
  });

  it("o webhook da Meta alimenta o funil das duas pesquisas", () => {
    const webhook = readFileSync("app/api/whatsapp/webhook/route.ts", "utf8");
    expect(webhook).toContain("applyNpsDispatchStatus(event)");
    expect(readFileSync("lib/chat/nps.ts", "utf8")).toContain("recordNpsDispatch");
    expect(readFileSync("lib/automations/engine-db.ts", "utf8").match(/recordNpsDispatch\(/g)?.length).toBeGreaterThanOrEqual(3);
  });
});

describe("duas notas por cliente e média composta", () => {
  const at = (day: number) => new Date(Date.UTC(2026, 10, day));
  const answers = [
    { contactId: "a", surveyType: "ATENDIMENTO", score: 10, answeredAt: at(1), store: "Loja Centro", person: "Ana" },
    { contactId: "a", surveyType: "PRODUTO_ADAPTACAO", score: 7, answeredAt: at(28) },
    { contactId: "b", surveyType: "ATENDIMENTO", score: 9, answeredAt: at(20), store: "Loja Centro", person: "Ana" },
    { contactId: "c", surveyType: "ATENDIMENTO", score: 4, answeredAt: at(2), store: "Loja Sul", person: "Bia" },
    { contactId: "c", surveyType: "PRODUTO_ADAPTACAO", score: 10, answeredAt: at(29) },
  ];
  const customers = customerScores(answers);
  const byId = Object.fromEntries(customers.map((item) => [item.contactId, item]));

  it("Nota 1, Nota 2 e média (a + b) / 2; só uma nota = ela mesma", () => {
    expect(byId.a).toMatchObject({ note1: 10, note2: 7, composite: 8.5, store: "Loja Centro" });
    expect(byId.b).toMatchObject({ note1: 9, note2: null, composite: 9 });
    expect(byId.c).toMatchObject({ note1: 4, note2: 10, composite: 7 });
  });

  it("o NPS consolidado usa a média do cliente, não cada resposta solta", () => {
    const composite = npsFromValues(customers.map((item) => scoreOf(item, "composite")!));
    // a = 8,5 (neutro), b = 9 (promotor), c = 7 (neutro) → NPS 33.
    expect(composite).toMatchObject({ count: 3, promoters: 1, neutrals: 2, detractors: 0, nps: 33, average: 8.2 });
    // Por resposta solta seriam 3 promotores e 1 detrator em 5 → 40: a média muda o resultado.
    expect(npsFromValues(answers.map((item) => item.score)).nps).toBe(40);
  });

  it("alternância Somente Nota 1 / Somente Nota 2", () => {
    const note1 = customers.map((item) => scoreOf(item, "note1")).filter((value): value is number => value !== null);
    const note2 = customers.map((item) => scoreOf(item, "note2")).filter((value): value is number => value !== null);
    expect(npsFromValues(note1)).toMatchObject({ count: 3, promoters: 2, detractors: 1, nps: 33 });
    expect(npsFromValues(note2)).toMatchObject({ count: 2, promoters: 1, neutrals: 1, nps: 50 });
  });

  it("ranking por loja e atendente na média composta", () => {
    const stores = rankBy(customers, "composite", (item) => item.store);
    expect(stores.find((row) => row.name === "Loja Centro")).toMatchObject({ count: 2, average: 8.8, nps: 50 });
    expect(rankBy(customers, "note2", (item) => item.person).find((row) => row.name === "Ana")).toMatchObject({ count: 1, average: 7 });
  });
});

describe("limpeza das avaliações de teste", () => {
  const sql = readFileSync("prisma/nps-cleanup-test-danielly.sql", "utf8");

  it("remove só a cliente de teste, sem acento e sem diferença de maiúsculas", () => {
    expect(sql).toContain("'DANIELLY RIBEIRO DE ARAUJO NUNES'");
    expect(sql).toMatch(/upper\(translate\(c\.name/);
    expect(sql).toMatch(/DELETE FROM "NpsFeedback" WHERE id IN \(SELECT id FROM nps_cleanup_target\)/);
    expect(sql).not.toMatch(/DELETE FROM "Contact"/);
  });

  it("guarda cópia antes de apagar e roda em transação", () => {
    expect(sql.indexOf("INSERT INTO nps_feedback_removed")).toBeLessThan(sql.indexOf("DELETE FROM"));
    expect(sql).toMatch(/BEGIN;[\s\S]*COMMIT;/);
  });

  it("sem as notas da cliente de teste, os indicadores não as contam", () => {
    const rows = [
      { contactId: "danielly", surveyType: "ATENDIMENTO", score: 5, answeredAt: new Date() },
      { contactId: "x", surveyType: "ATENDIMENTO", score: 10, answeredAt: new Date() },
    ];
    const cleaned = rows.filter((row) => row.contactId !== "danielly");
    const customers = customerScores(cleaned);
    expect(customers.map((item) => item.contactId)).toEqual(["x"]);
    expect(npsFromValues(customers.map((item) => item.composite)).nps).toBe(100);
  });
});
