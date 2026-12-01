import { describe, expect, it } from "vitest";
import { normalizeSearchText, parseSearch, phoneSearchVariants, SQL_ACCENTED, SQL_PLAIN } from "@/lib/chat/search";

describe("busca de conversas: normalização", () => {
  it("ignora acento, maiúscula e espaços extras", () => {
    expect(normalizeSearchText("  JOÃO   Gonçalves  ")).toBe("joao goncalves");
    expect(parseSearch("MARIA DE FÁTIMA").map((token) => token.text)).toEqual(["maria", "de", "fatima"]);
  });

  it("translate() do SQL cobre as mesmas letras", () => {
    expect(SQL_ACCENTED.length).toBe(SQL_PLAIN.length);
    for (const [index, char] of [...SQL_ACCENTED].entries()) expect(normalizeSearchText(char)).toBe(SQL_PLAIN[index]);
  });

  it("final do telefone e número da OS", () => {
    expect(parseSearch("1771")).toEqual([{ text: "1771", phones: ["1771"], order: "1771" }]);
    expect(parseSearch("115280")[0].order).toBe("115280");
  });

  it("telefone com máscara, DDI e 9º dígito vira um token só", () => {
    const [token] = parseSearch("+55 (62) 99999-1771");
    expect(token.phones).toEqual(["62999991771", "6299991771"]);
    expect(token.order).toBeNull();
    expect(phoneSearchVariants("6299991771")).toEqual(["6299991771", "62999991771"]);
    expect(phoneSearchVariants("12")).toEqual([]);
  });

  it("termo vazio não busca", () => {
    expect(parseSearch("   ")).toEqual([]);
  });
});
