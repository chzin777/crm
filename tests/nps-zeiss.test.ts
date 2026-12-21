import { describe, expect, it } from "vitest";
import { buildNpsList } from "@/lib/nps-scale";
import { isZeissStoreCode, ZEISS_LIST_BODY, ZEISS_NPS_TEMPLATES } from "@/lib/nps-zeiss-text";

const stores = [{ name: "LJ 34-ZVC MARISTA UNILENTES IND COM DE LENTES LTDA" }, { name: "LJ 38-ZVC GYN SHOPPING JOAO VICTOR" }, { name: "LJ 35 BETULIA MOTTA GOMES" }, { name: "LJ 13 UNILENTES" }];

describe("NPS das lojas ZEISS Vision Center", () => {
  it("reconhece a loja pelo código do VMSet, não pelo sequencial interno", () => {
    expect(isZeissStoreCode(stores, "34")).toBe(true);
    expect(isZeissStoreCode(stores, "038")).toBe(true);
    for (const code of ["35", "13", "3", ""]) expect(isZeissStoreCode(stores, code)).toBe(false);
  });

  it("se apresenta como ZEISS e nunca cita a Óticas Brasil", () => {
    const texts = [...Object.values(ZEISS_NPS_TEMPLATES).map((item) => item.body), ...Object.values(ZEISS_LIST_BODY)];
    for (const text of texts) {
      expect(text).toContain("ZEISS Vision Center");
      expect(text).not.toMatch(/Óticas Brasil|[–—]/);
    }
    expect(buildNpsList("PRODUTO_ADAPTACAO", "PEDRO FELIX", ZEISS_LIST_BODY.PRODUTO_ADAPTACAO).body).toMatch(/^Olá, Pedro! .*ZEISS Vision Center/u);
  });
});
