import { afterEach, describe, expect, it, vi } from "vitest";
import { forwardTargets, forwardWebhook } from "@/lib/instagram/forward";

const URL_ZEISS = "https://zeiss.test/api/instagram/webhook";
const CONFIG = `222=${URL_ZEISS}`;
const payload = (...ids: string[]) => JSON.stringify({ object: "instagram", entry: ids.map((id) => ({ id })) });

describe("repasse dos avisos do Instagram para o CRM do outro perfil", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("repassa só o perfil configurado, uma vez por aviso", () => {
    expect(forwardTargets(payload("222", "222"), CONFIG)).toEqual([URL_ZEISS]);
    expect(forwardTargets(payload("111"), CONFIG)).toEqual([]);
    expect(forwardTargets(payload("222"), "")).toEqual([]);
  });

  it("mantém corpo e assinatura, e não quebra com o destino fora do ar", async () => {
    const send = vi.fn().mockResolvedValueOnce(new Response("ok")).mockRejectedValueOnce(new Error("fora do ar"));
    vi.stubGlobal("fetch", send);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await forwardWebhook("corpo", "sha256=abc", [URL_ZEISS]);
    expect(send.mock.calls[0][1]).toMatchObject({ method: "POST", body: "corpo", headers: { "x-hub-signature-256": "sha256=abc" } });
    await expect(forwardWebhook("corpo", null, [URL_ZEISS])).resolves.toBeUndefined();
  });
});
