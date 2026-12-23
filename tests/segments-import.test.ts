import { beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";

type Row = { id: string; sourceKey: string; name: string; cpf: string | null; phone: string | null; email: string | null; marketingOptOut: boolean };
const state = vi.hoisted(() => ({ contacts: [] as Row[], saved: null as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api-auth", () => ({
  forbidUnless: async () => null,
  requireApiSession: async () => ({ id: "u1" }),
  getUserAccess: async () => ({ isAdmin: true, modules: { segmentos: true, campanhas: true }, permissions: {} }),
}));
vi.mock("@/lib/cache", () => ({ invalidateCache: async () => undefined }));
vi.mock("@/lib/automations/engine-db", () => ({ emitStageChanges: () => undefined }));
vi.mock("@/lib/own-clients", () => ({ ownContactIds: async () => null, ownCards: (v: unknown) => v, mergeOwnCards: (_a: unknown, b: unknown) => b }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: async () => [],
    $executeRaw: async () => 0,
    contact: {
      createMany: async ({ data }: { data: Omit<Row, "id" | "marketingOptOut">[] }) => {
        for (const row of data) state.contacts.push({ ...row, id: `c${state.contacts.length}`, marketingOptOut: false });
        return { count: data.length };
      },
      findMany: async ({ where }: { where: { sourceKey?: { in: string[] }; id?: { in: string[] } } }) => {
        const keys = new Set(where.sourceKey?.in ?? where.id?.in);
        return state.contacts.filter((row) => keys.has(where.sourceKey ? row.sourceKey : row.id));
      },
    },
    crmWorkspaceData: {
      updateMany: async ({ data }: { data: { value: unknown } }) => { state.saved = data.value; return { count: 1 }; },
      findUniqueOrThrow: async () => ({ value: state.saved, updatedAt: new Date() }),
    },
  },
}));

const { POST } = await import("@/app/api/segments/import/route");
const { PUT } = await import("@/app/api/crm/[resource]/route");

beforeEach(() => {
  state.contacts = [];
  state.saved = null;
});

const save = (resource: string, contacts: number) => {
  const ids = Array.from({ length: contacts }, (_, index) => `c${String(index).padStart(24, "0")}`);
  const body = JSON.stringify({ data: [{ id: "seg-1", contatosSelecionados: ids }], revision: new Date().toISOString() });
  return PUT(new Request(`http://crm/api/crm/${resource}`, { method: "PUT", body }), { params: Promise.resolve({ resource }) });
};

describe("base de clientes por planilha", () => {
  it("cadastra e vincula os contatos de um .xlsx", async () => {
    const sheet = XLSX.utils.aoa_to_sheet([["Nome", "CPF", "Telefone Celular"], ["Ana", 12345678901, 62999998888], ["Bia", "", "(62) 98888-7777"]]);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "Base");
    const form = new FormData();
    form.append("file", new File([new Uint8Array(XLSX.write(book, { type: "buffer", bookType: "xlsx" }))], "base.xlsx"));
    const response = await POST(new Request("http://crm/api/segments/import", { method: "POST", body: form }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ rows: 2, linked: 2, created: 2, notFound: 0 });
  });

  it("salva segmentos com 200 mil contatos somados", async () => {
    expect((await save("segments", 200_000)).status).toBe(200);
  });

  it("os demais recursos continuam limitados a 2 MB", async () => {
    expect((await save("criteria", 80_000)).status).toBe(413);
  });
});
