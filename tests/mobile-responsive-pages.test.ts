import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("responsividade mobile das páginas", () => {
  it("html/body nunca vazam para os lados (clip mantém o sticky)", () => {
    expect(read("app/globals.css")).toMatch(/html,\s*body\s*\{\s*overflow-x: clip;/);
  });

  it("tabelas largas: rolagem contida com 1ª coluna fixa no celular", () => {
    const css = read("app/globals.css");
    expect(css).toMatch(/\.table-sticky-first :is\(th, td\):first-child \{\s*position: sticky;/);
    const tables = [
      "app/produtos/page.tsx", "app/lojas/page.tsx", "app/clientes-vip/page.tsx", "app/segmentos/page.tsx", "app/campanhas/campaigns-view.tsx",
      "app/usuarios/page.tsx", "components/brasil-points/RankingTab.tsx", "components/NpsWhatsappPanel.tsx", "components/metrics/ConversionInsights.tsx",
    ];
    for (const file of tables) expect(read(file), file).toContain("table-sticky-first");
  });

  it("/contatos vira cards no celular e mantém a tabela no desktop", () => {
    const page = read("app/contatos/page.tsx");
    expect(page).toMatch(/<ul className="[^"]*md:hidden/);
    expect(page).toContain('className="hidden overflow-x-auto md:block"');
  });

  it("páginas sem padding lateral dobrado no celular", () => {
    for (const file of ["app/contatos/page.tsx", "app/modelos/page.tsx", "app/segmentos/page.tsx", "app/lojas/page.tsx", "app/usuarios/page.tsx", "app/nps/page.tsx", "app/painel/page.tsx", "app/metricas-atendimento/page.tsx"]) {
      // A margem vem do CrmShell: a tela não põe padding lateral nem superior próprio.
      const main = read(file).match(/<main[^>]*className="([^"]*)"/)?.[1] ?? "";
      expect(main, file).toMatch(/\bmin-w-0\b/);
      expect(main, file).not.toMatch(/(^|[\s:])(p|px|pl|pr|pt)-[1-9]/);
    }
  });
});
