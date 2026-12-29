import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { applyBrand, applyColors, applyText } from "../scripts/apply-brand.mjs";

const brand = JSON.parse(readFileSync("brands/zeiss/brand.json", "utf8"));
const dirs: string[] = [];
function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), "brand-"));
  dirs.push(dir);
  mkdirSync(join(dir, "components"));
  mkdirSync(join(dir, "lib"));
  cpSync("brands", join(dir, "brands"), { recursive: true });
  mkdirSync(join(dir, "lib/ai"));
  for (const { file } of brand.edits) cpSync(file, join(dir, file));
  return dir;
}
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe("montagem do CRM por marca", () => {
  it("troca o nome respeitando a concordância e o endereço do CRM", () => {
    expect(applyText("Chegou coleção nova nas Óticas Brasil", brand)).toBe("Chegou coleção nova na ZEISS Vision Center");
    expect(applyText("Aqui é da Óticas Brasil. https://crm.oticasbrasil.com.br/r/x", brand)).toBe("Aqui é da ZEISS Vision Center. https://zeiss.oticasbrasil.com.br/r/x");
  });

  it("troca cores em hexadecimal e em rgba, sem trocar duas vezes nem pegar cor parecida", () => {
    const colors = { "#051647": "#002187", "#002187": "#ffffff" };
    expect(applyColors("bg-[#051647] #002187 #0516471a #05164", colors)).toBe("bg-[#002187] #ffffff #0021871a #05164");
    expect(applyColors("rgba(5,22,71,.1) rgba(5, 22, 71, 1) rgba(5_22_71/0.2) rgba(5,22,710)", colors)).toBe("rgba(0,33,135,.1) rgba(0, 33, 135, 1) rgba(0_33_135/0.2) rgba(5,22,710)");
  });

  it("nunca altera o repositório", () => {
    const dir = sandbox();
    mkdirSync(join(dir, ".git"));
    expect(() => applyBrand({ dir, name: "zeiss" })).toThrow(/repositório/);
  });

  it("não publica com a marca antiga sobrando nem sem as logos", () => {
    const dir = sandbox();
    rmSync(join(dir, "brands/zeiss/files"), { recursive: true, force: true });
    writeFileSync(join(dir, "lib/contato.ts"), 'export const email = "vendas@oticasbrasil.com.br";');
    expect(() => applyBrand({ dir, name: "zeiss" })).toThrow(/lib\/contato\.ts:1: sobrou[\s\S]*falta o arquivo/);
  });

  it("tira do menu o que a marca não usa", () => {
    const dir = sandbox();
    applyBrand({ dir, name: "zeiss", draft: true });
    const menu = readFileSync(join(dir, "components/nav-items.ts"), "utf8");
    expect(menu).not.toContain('"/brasil-points"');
    expect(menu).toContain('"/instagram"');
    expect(menu).toContain('"/vendas/campanhas"]');
  });

  it("a IA chama cada loja ZEISS pelo nome do shopping, não pelo setor", () => {
    const dir = sandbox();
    applyBrand({ dir, name: "zeiss", draft: true });
    for (const file of ["lib/ai/stock.ts", "lib/ai/business-guard.ts"]) {
      const source = readFileSync(join(dir, file), "utf8").match(/match\((\/ZEISS Vision Center.+?\/i)\)/)?.[1] ?? "";
      const pattern = new RegExp(source.slice(1, -2), "i");
      expect("LJ 38 - ZEISS Vision Center Goiânia Shopping".match(pattern)?.[1]).toBe("Goiânia Shopping");
    }
  });

  it("o build da Óticas Brasil não passa pela troca", () => {
    const docker = readFileSync("Dockerfile", "utf8");
    expect(docker).toMatch(/ARG BRAND=\n/);
    expect(docker).toContain('if [ -n "$BRAND" ]');
    expect(existsSync("brands/oticas")).toBe(false);
  });
});
