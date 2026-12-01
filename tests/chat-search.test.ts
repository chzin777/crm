import { describe, expect, it } from "vitest";
import { maskCpfDigits, normalizeSearchText, parseSearch, phoneSearchVariants, SQL_ACCENTED, SQL_PLAIN } from "@/lib/chat/search";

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
    expect(parseSearch("1771")).toEqual([{ text: "1771", phones: ["1771"], order: "1771", cpf: null }]);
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

describe("busca por CPF", () => {
  it("CPF com e sem máscara vira o mesmo trecho", () => {
    expect(parseSearch("123.456.789-00")[0].cpf).toBe("12345678900");
    expect(parseSearch("12345678900")[0].cpf).toBe("12345678900");
    expect(parseSearch("456789")[0].cpf).toBe("456789");
    expect(parseSearch("1771")[0].cpf).toBeNull();
    expect(parseSearch("jose")[0].cpf).toBeNull();
  });

  it("mascara o CPF para diferenciar homônimos", () => {
    expect(maskCpfDigits("12345678900")).toBe("***.456.789-**");
    expect(maskCpfDigits(null)).toBeNull();
    expect(maskCpfDigits("123")).toBeNull();
  });
});
