import { describe, expect, it } from "vitest";
import { resolveTemplateCategory } from "@/lib/meta-pricing-shared";

const templates = [
  { name: "black_friday", language: "pt_BR", category: "MARKETING" },
  { name: "aviso_pedido", language: "en_US", category: "UTILITY" },
];

describe("categoria cobrada do envio (Gasto em /campanhas)", () => {
  it("usa a categoria gravada no envio antes de consultar a Meta", () => {
    expect(resolveTemplateCategory({ name: "x", language: "pt_BR", category: "utility" }, [])).toEqual({ category: "UTILITY", assumed: false });
  });

  it("acha o modelo na Meta por nome e idioma, ou só pelo nome", () => {
    expect(resolveTemplateCategory({ name: "black_friday", language: "pt_BR" }, templates)).toEqual({ category: "MARKETING", assumed: false });
    expect(resolveTemplateCategory({ name: "aviso_pedido", language: "pt_BR" }, templates)).toEqual({ category: "UTILITY", assumed: false });
  });

  it("modelo que sumiu da Meta não zera o gasto: presume marketing e avisa", () => {
    expect(resolveTemplateCategory({ name: "modelo_excluido", language: "pt_BR" }, templates)).toEqual({ category: "MARKETING", assumed: true });
    expect(resolveTemplateCategory({ name: "modelo_excluido", language: "pt_BR", category: "" }, [])).toEqual({ category: "MARKETING", assumed: true });
  });

  it("mensagem livre (sem modelo) segue sem cobrança", () => {
    expect(resolveTemplateCategory(null, templates)).toEqual({ category: null, assumed: false });
    expect(resolveTemplateCategory({ name: "" }, templates)).toEqual({ category: null, assumed: false });
  });
});
