import { describe, expect, it } from "vitest";
import { pickAcrossStores, pickRoundRobin } from "@/lib/chat/queue-rules";
import { detectOptOutCommand } from "@/lib/marketing-opt-out";

const pool = [
  { id: "a", store: "13" },
  { id: "b", store: "7" },
  { id: "c", store: "13" },
];

describe("rodízio da fila", () => {
  it("distribui 1 a 1 pela ordem", () => {
    expect([0, 1, 2, 3].map((cursor) => pickRoundRobin(pool, cursor, null, false)?.pick.id)).toEqual(["a", "b", "c", "a"]);
  });

  it("prioriza a loja do cliente e transborda quando não há ninguém dela", () => {
    expect([0, 1, 2].map((cursor) => pickRoundRobin(pool, cursor, "13", true)?.pick.id)).toEqual(["a", "c", "a"]);
    expect(pickRoundRobin(pool, 0, "13", true)?.byStore).toBe(true);
    expect(pickRoundRobin(pool, 1, "99", true)).toEqual({ pick: pool[1], byStore: false });
    expect(pickRoundRobin(pool, 0, "13", false)?.byStore).toBe(false);
  });

  it("sem atendente livre não escolhe ninguém", () => {
    expect(pickRoundRobin([], 0, "13", true)).toBeNull();
  });
});

describe("rodízio de campanha entre lojas", () => {
  // 4 atendentes da loja 34, 1 da 38, 1 da 39: mesmo com a 34 cheia de gente, cada loja entra 1x por volta.
  const agents = [
    { id: "a34", store: "34", load: 0 },
    { id: "b34", store: "34", load: 0 },
    { id: "c34", store: "34", load: 0 },
    { id: "d34", store: "34", load: 0 },
    { id: "e38", store: "38", load: 0 },
    { id: "f39", store: "39", load: 0 },
  ];

  it("gira pelas lojas, não pela quantidade de atendentes de cada uma", () => {
    expect([0, 1, 2, 3].map((cursor) => pickAcrossStores(agents, cursor)?.pick.store)).toEqual(["34", "38", "39", "34"]);
  });

  it("dentro da loja da vez pega o menos carregado", () => {
    const carregados = [
      { id: "a34", store: "34", load: 5 },
      { id: "b34", store: "34", load: 2 },
      { id: "e38", store: "38", load: 0 },
    ];
    expect(pickAcrossStores(carregados, 0)?.pick.id).toBe("b34");
    expect(pickAcrossStores(carregados, 0)?.acrossStores).toBe(true);
  });

  it("uma loja só não quebra o rodízio", () => {
    const soUma = [{ id: "a34", store: "34", load: 0 }];
    expect([0, 1].map((cursor) => pickAcrossStores(soUma, cursor)?.pick.id)).toEqual(["a34", "a34"]);
    expect(pickAcrossStores([], 0)).toBeNull();
  });
});

describe("descadastro ampliado", () => {
  it("aceita botão da Meta e variações, mas não 'cancelar' solto", () => {
    expect(detectOptOutCommand("Parar promoções")).toBe("opt_out");
    expect(detectOptOutCommand("PARE")).toBe("opt_out");
    expect(detectOptOutCommand("Não quero mais receber!")).toBe("opt_out");
    expect(detectOptOutCommand("cancelar")).toBeNull();
  });
});
