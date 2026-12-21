import { describe, expect, it } from "vitest";
import { change, dailySeries, median, toPeriod, topTerms, windows } from "@/lib/instagram/analytics";
import { normalizeInstagramHandle } from "@/lib/instagram/handle";

describe("painéis do Instagram", () => {
  it("período aceita só 7, 30 ou 90 dias", () => {
    expect(toPeriod("7")).toBe(7);
    expect(toPeriod(90)).toBe(90);
    expect(toPeriod("15")).toBe(30);
    expect(toPeriod(undefined)).toBe(30);
  });

  it("janela anterior tem o mesmo tamanho da atual", () => {
    const now = Date.UTC(2026, 11, 21, 15);
    const range = windows(7, now);
    expect(range.until.getTime() - range.since.getTime()).toBe(range.since.getTime() - range.previousSince.getTime());
    expect(range.until.getTime()).toBe(now);
  });

  it("série diária soma por dia e preenche os dias vazios com zero", () => {
    const now = Date.UTC(2026, 11, 21, 15);
    const day = 86_400_000;
    const rows = [{ at: now - 1000, v: 2 }, { at: now - 2000, v: 3 }, { at: now - 2 * day, v: 1 }];
    const series = dailySeries(rows, (row) => new Date(row.at), (row) => row.v, 7, now);
    expect(series).toHaveLength(7);
    expect(series.at(-1)?.value).toBe(5);
    expect(series.reduce((sum, point) => sum + point.value, 0)).toBe(6);
    expect(series.filter((point) => point.value === 0)).toHaveLength(5);
  });

  it("mediana com quantidade par e ímpar", () => {
    expect(median([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 2, 3, 10])).toBe(2.5);
  });

  it("variação contra o período anterior", () => {
    expect(change(150, 100)).toBe(50);
    expect(change(5, 0)).toBeNull();
    expect(change(null, 10)).toBeNull();
  });

  it("palavras mais ditas ignoram palavras comuns e contam uma vez por comentário", () => {
    const result = topTerms(["Que óculos lindo lindo!", "lindo demais o óculos", "qual o preço?", "😍😍", "amei 😍"]);
    const words = Object.fromEntries(result.words.map((item) => [item.word, item.count]));
    expect(words.lindo).toBe(2);
    expect(words["óculos"]).toBe(2);
    expect(words.que).toBeUndefined();
    expect(words.o).toBeUndefined();
    expect(result.emojis[0]).toEqual({ emoji: "😍", count: 3 });
  });
});

describe("@ do Instagram no cadastro", () => {
  it("aceita @, link do perfil e maiúsculas", () => {
    expect(normalizeInstagramHandle("@Maria.Silva")).toBe("maria.silva");
    expect(normalizeInstagramHandle(" https://www.instagram.com/joao_1/?hl=pt ")).toBe("joao_1");
    expect(normalizeInstagramHandle("")).toBe("");
  });

  it("recusa @ com espaço ou caractere proibido", () => {
    expect(normalizeInstagramHandle("maria silva")).toBeNull();
    expect(normalizeInstagramHandle("maria#1")).toBeNull();
    expect(normalizeInstagramHandle("a".repeat(31))).toBeNull();
  });
});
