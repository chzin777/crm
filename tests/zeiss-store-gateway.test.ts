import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Roda filter_payload do serviço Python com as lojas ZEISS. */
function filter(path: string, data: unknown) {
  const code = 'import importlib.util,json,sys\ns=importlib.util.spec_from_file_location("g","scripts/vmset-store-gateway.py");g=importlib.util.module_from_spec(s);s.loader.exec_module(g)\np,d=json.load(sys.stdin);print(json.dumps(g.filter_payload(p,d,{"34","38","39"})))';
  return JSON.parse(execFileSync("python3", ["-c", code], { input: JSON.stringify([path, data]), encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } }));
}

describe("filtro de lojas ZEISS", () => {
  it("vendas, devoluções e estoque só das lojas ZEISS", () => {
    expect(filter("/sales/range", { items: [{ id: 1, store: "34" }, { id: 2, store: "4" }, { id: 3, store: "038" }], returns: [{ store: "13" }] })).toEqual({ items: [{ id: 1, store: "34" }, { id: 3, store: "038" }], returns: [] });
    expect(filter("/catalog/stock", { at: 1, items: [["A", "39", "x", 1, 0], ["A", "3", "y", 1, 0]] }).items).toEqual([["A", "39", "x", 1, 0]]);
  });

  it("cobrança e parcelas: nada de outra loja, nem o nome de quem só compra na rede", () => {
    expect(filter("/receivables", { items: [{ id: "1", storeCode: "39" }, { id: "2", storeCode: "139" }] }).items).toEqual([{ id: "1", storeCode: "39" }]);
    expect(filter("/installments", { found: true, name: "Maria", items: [{ loja: "LJ 13 UNILENTES" }] })).toEqual({ found: false, name: null, items: [] });
    expect(filter("/events", { items: [{ store: "LJ 34-ZVC MARISTA" }, { store: "LJ 03 MAISA" }, { store: "" }] }).items).toEqual([{ store: "LJ 34-ZVC MARISTA" }]);
  });

  it("consulta que não separa por loja não é liberada", () => {
    expect(filter("/orders/credit/customer", { customer: {} })).toBeNull();
    expect(filter("/nova-consulta", { items: [] })).toBeNull();
  });

  it("a sincronização só lê o banco da Óticas Brasil", () => {
    const script = readFileSync("scripts/zeiss-sync.py", "utf8");
    expect(script.match(/run\(SOURCE/g)).toHaveLength(1);
    expect(script).toContain("BEGIN TRANSACTION READ ONLY");
  });

  it("o histórico não se repete a cada sincronização (a tabela não tem chave única)", () => {
    const script = readFileSync("scripts/zeiss-sync.py", "utf8");
    const insert = script.slice(script.indexOf('INSERT INTO "ImportedSale"'), script.indexOf("'historico='"));
    expect(insert).toContain("row_number()");
    expect(insert).not.toContain("ON CONFLICT");
  });
});
