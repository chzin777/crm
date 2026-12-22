import * as XLSX from "xlsx";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ user: null as { id: string } | null, isAdmin: false, load: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api-auth", () => ({ requireApiSession: async () => state.user, getUserAccess: async () => ({ isAdmin: state.isAdmin }) }));
vi.mock("@/lib/audit-log", () => ({ auditAction: vi.fn() }));
vi.mock("@/lib/inactive-customers-db", () => ({ loadInactiveCustomers: state.load, salesStoreOptions: async () => [] }));
import { GET, POST } from "@/app/api/contacts/inactive/route";
import { inactiveCustomersFile, inactiveCutoff } from "@/lib/inactive-customers";

const row = { store: "1", name: "Ana", phone: "5562999998888", city: "Goiânia", lastPurchase: "2025-01-10", optOut: false };
const post = (body: unknown) => POST(new Request("http://crm/api/contacts/inactive", { method: "POST", body: JSON.stringify(body) }));

describe("exportação de clientes sem compra", () => {
  beforeEach(() => {
    state.user = { id: "u1" };
    state.isAdmin = true;
    state.load.mockReset().mockResolvedValue([row]);
  });

  it("calcula o corte por mês de calendário, sem passar do fim do mês", () => {
    expect(inactiveCutoff("2026-12-22", 12)).toBe("2025-12-22");
    expect(inactiveCutoff("2026-08-31", 6)).toBe("2026-02-28");
    expect(inactiveCutoff("2026-01-15", 24)).toBe("2024-01-15");
  });

  it("cria uma aba por loja, com data de verdade e quem recusou campanhas", async () => {
    const book = XLSX.read(await inactiveCustomersFile([row, { ...row, store: "202", name: "Bia", phone: null, optOut: true }], ["202", "1", "38"], (phone) => phone ?? ""), { type: "array" });
    expect(book.SheetNames).toEqual(["Loja 01", "Loja 38", "Loja 202"]);
    expect(XLSX.utils.sheet_to_json(book.Sheets["Loja 01"], { header: 1, raw: false })).toEqual([["Nome", "Telefone", "Cidade", "Última compra", "Aceita campanhas"], ["Ana", "5562999998888", "Goiânia", "10/01/2025", "Sim"]]);
    expect(book.Sheets["Loja 01"].D2.t).toBe("n");
    expect(book.Sheets["Loja 202"].E2.v).toBe("Não");
  });

  it("só administrador exporta", async () => {
    state.isAdmin = false;
    expect((await GET()).status).toBe(403);
    expect((await post({ stores: ["1"], months: 12 })).status).toBe(403);
    state.user = null;
    expect((await post({ stores: ["1"], months: 12 })).status).toBe(401);
    expect(state.load).not.toHaveBeenCalled();
  });

  it("valida os filtros e devolve a planilha", async () => {
    expect((await post({ stores: [], months: 12 })).status).toBe(400);
    expect((await post({ stores: ["1"], months: 1 })).status).toBe(400);
    const response = await post({ stores: ["1"], months: 12 });
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Total-Clientes")).toBe("1");
    state.load.mockResolvedValue([]);
    expect((await post({ stores: ["1"], months: 12 })).status).toBe(404);
  });
});
