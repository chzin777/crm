import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/ai/store", async () => {
  const { sanitizeAiSettings } = await import("@/lib/ai/settings");
  return { readAiSettings: vi.fn(async () => sanitizeAiSettings({ model: "gpt-5.4", temperature: 0.2 })), recordAiUsage: vi.fn(async () => undefined) };
});

import { aiJson, AiError } from "@/lib/ai/openai";
import { groupCustomerLab, labFactsForAi, labStatusReply, type VmsetLabItem } from "@/lib/unilentes/customer-lab";

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const ok = reply(200, { choices: [{ message: { content: "{\"reply\":\"oi\"}" } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });

beforeEach(() => {
  process.env.OPENAI_API_KEY = "sk-test";
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("OpenAI instável: novas tentativas antes de desistir", () => {
  it("500 seguido de sucesso responde normalmente (sem transbordo)", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(reply(500, { error: { message: "boom" } })).mockResolvedValueOnce(ok);
    vi.stubGlobal("fetch", fetchMock);
    const result = aiJson<{ reply: string }>([{ role: "user", content: "oi" }], { feature: "teste" });
    await vi.runAllTimersAsync();
    await expect(result).resolves.toEqual({ reply: "oi" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("três 503 seguidos: aí sim a IA fica indisponível", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => reply(503, { error: { message: "down" } }));
    vi.stubGlobal("fetch", fetchMock);
    const result = aiJson([{ role: "user", content: "oi" }], { feature: "teste" });
    const settled = result.catch((error) => error);
    await vi.runAllTimersAsync();
    const error = await settled;
    expect(error).toBeInstanceOf(AiError);
    expect((error as AiError).message).toContain("instável");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("falta de crédito não repete", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => reply(429, { error: { type: "insufficient_quota" } }));
    vi.stubGlobal("fetch", fetchMock);
    const settled = aiJson([{ role: "user", content: "oi" }], { feature: "teste" }).catch((error) => error);
    await vi.runAllTimersAsync();
    expect((await settled as AiError).creditExhausted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("resposta pronta com o status real da OS (IA fora do ar)", () => {
  const TODAY = "2026-12-09";
  const item = (patch: Partial<VmsetLabItem>): VmsetLabItem => ({
    id: "1", protocol: "8445A", labOrder: null, situation: "Produzido", sentToLab: "2026-12-08T14:35:39", labDue: "2026-12-09T16:00:00",
    finishedAt: "2026-12-09T15:20:29", deliveredAt: null, order: "8445", issuedAt: "2026-12-05T10:46:22", store: "LJ 35 BETULIA MOTTA GOMES DE OLIVEIRA LTDA", ...patch,
  });

  it("OS produzida: pronto para retirada, com a loja sem a razão social", () => {
    const facts = labFactsForAi(groupCustomerLab([item({})], new Map(), TODAY), TODAY);
    const text = labStatusReply(facts, "RUTH SILVA");
    expect(text).toContain("Ruth, consultei aqui no sistema.");
    expect(text).toContain("OS 8445");
    expect(text).not.toContain("BETULIA");
  });

  it("sem OS em andamento não inventa resposta (segue para a equipe)", () => {
    expect(labStatusReply({ os_em_andamento: [] }, "Ruth")).toBeNull();
  });

  it("mesmo número de OS em outra loja (franquia) não se mistura", () => {
    const orders = groupCustomerLab([item({}), item({ id: "franquia:9", store: "LJ 502 OTICAS SANCHES" })], new Map(), TODAY);
    expect(orders).toHaveLength(2);
  });
});
