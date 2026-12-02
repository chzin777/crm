import { describe, expect, it } from "vitest";
import { placeLabel, placeOptions, regionOf, scopeStores, storeInPlace } from "@/lib/sales-live/filters";

const stores = [
  { store: "13", state: "GO" },
  { store: "18", state: "GO" },
  { store: "203", state: "DF" },
  { store: "301", state: "TO" },
  { store: "999" },
];

describe("filtro Estado/Região do /vendas/ao-vivo", () => {
  it("UF e região pelo cadastro; loja sem UF só aparece com o filtro limpo", () => {
    expect(regionOf("go")).toBe("Centro-Oeste");
    expect(regionOf("TO")).toBe("Norte");
    expect(storeInPlace("GO", "uf:GO")).toBe(true);
    expect(storeInPlace("TO", "uf:GO")).toBe(false);
    expect(storeInPlace("DF", "reg:Centro-Oeste")).toBe(true);
    expect(storeInPlace(undefined, "uf:GO")).toBe(false);
    expect(storeInPlace(undefined, "")).toBe(true);
  });

  it("GO mostra só as lojas de Goiás; TO só as de Tocantins; limpar volta para todas", () => {
    expect(scopeStores([], "uf:GO", stores)).toEqual(["13", "18"]);
    expect(scopeStores([], "uf:TO", stores)).toEqual(["301"]);
    expect(scopeStores([], "reg:Centro-Oeste", stores)).toEqual(["13", "18", "203"]);
    expect(scopeStores([], "", stores)).toEqual([]);
  });

  it("lojas escolhidas ficam dentro do estado; estado sem loja não vira 'todas'", () => {
    expect(scopeStores(["13", "301"], "uf:GO", stores)).toEqual(["13"]);
    expect(scopeStores(["301"], "uf:GO", stores)).toEqual(["__sem_loja__"]);
    expect(scopeStores([], "uf:MG", stores)).toEqual(["__sem_loja__"]);
  });

  it("opções: regiões (quando há mais de uma) e UFs com a contagem de lojas", () => {
    expect(placeOptions(stores).map((option) => option.label)).toEqual([
      "Região Centro-Oeste (3 lojas)", "Região Norte (1 loja)", "DF (1 loja)", "GO (2 lojas)", "TO (1 loja)",
    ]);
    expect(placeLabel("uf:GO")).toBe("GO");
    expect(placeLabel("reg:Norte")).toBe("Região Norte");
  });
});
