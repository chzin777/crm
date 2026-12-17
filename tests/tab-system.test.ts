import { describe, expect, it } from "vitest";
import { tabForPath } from "@/lib/crm-tabs";

describe("guias globais do CRM", () => {
  it("abre as telas do Financeiro, Indicação Premiada e Perfil como guia ao navegar para a rota", () => {
    for (const href of ["/financeiro/regua", "/financeiro/campanhas", "/financeiro/inadimplentes", "/financeiro/logs", "/indicacoes", "/perfil"]) {
      expect(tabForPath(href)).toBe(href);
    }
  });
});
