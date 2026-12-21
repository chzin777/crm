import { describe, expect, it } from "vitest";
import { MODULES } from "@/lib/permissions";
import { RELEASE, releaseItemsFor } from "@/lib/release-notes";

describe("novidades da versão", () => {
  it("cada pessoa vê só as novidades das telas que acessa", () => {
    expect(releaseItemsFor({ instagram: true }).map((item) => item.art)).toEqual(["directs", "comentarios", "posts"]);
    expect(releaseItemsFor(Object.fromEntries(MODULES.map((module) => [module.key, true])))).toHaveLength(RELEASE.items.length);
    expect(releaseItemsFor(null)).toEqual([]);
  });

  it("textos sem travessão", () => {
    for (const item of RELEASE.items) expect(`${item.title} ${item.text} ${item.action} ${item.notice ?? ""}`).not.toMatch(/[–—]/);
  });

  it("deixa claro que os directs de clientes dependem da Meta", () => {
    expect(RELEASE.items.find((item) => item.art === "directs")?.notice).toContain("Meta");
  });
});
