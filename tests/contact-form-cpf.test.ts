import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cpfProblem, displayBirthDate, maskCpf, normalizeBirthInput } from "@/lib/contact-form";

describe("CPF na ficha do cliente", () => {
  it("máscara progressiva, aceita colar com ou sem pontuação e nunca passa de 11 números", () => {
    expect(maskCpf("123")).toBe("123");
    expect(maskCpf("1234")).toBe("123.4");
    expect(maskCpf("1234567")).toBe("123.456.7");
    expect(maskCpf("12345678909")).toBe("123.456.789-09");
    expect(maskCpf("123.456.789-09")).toBe("123.456.789-09");
    expect(maskCpf("123 456 789 09 99")).toBe("123.456.789-09");
    // Apagar o último caractere (o hífen some sozinho) não trava a digitação.
    expect(maskCpf("123.456.789-0")).toBe("123.456.789-0");
    expect(maskCpf("123.456.789")).toBe("123.456.789");
  });

  it("valida tamanho e dígitos verificadores; vazio é permitido", () => {
    expect(cpfProblem("")).toBeNull();
    expect(cpfProblem("123.456.789-09")).toBeNull();
    expect(cpfProblem("123.456.789-00")).toBe("CPF inválido: confira os números.");
    expect(cpfProblem("111.111.111-11")).toBe("CPF inválido: confira os números.");
    expect(cpfProblem("123.456")).toBe("CPF deve ter 11 números.");
  });

  it("campo de CPF da ficha de /contatos não fica mais travado (readOnly/cursor-not-allowed)", () => {
    const source = readFileSync("components/contacts/ContactDetailModal.tsx", "utf8");
    expect(source).not.toMatch(/readOnly value=\{selectedContact\.cpf/);
    expect(source).toContain("cpf: maskCpf(event.target.value)");
  });
});

describe("data de nascimento legada do VMSet", () => {
  it("formato longo do JavaScript vira dd/mm/aaaa (antes estourava o limite e travava o salvar)", () => {
    expect(displayBirthDate("Fri Apr 01 1994 00:00:00 GMT+0000 (Coordinated Universal Time)")).toBe("01/04/1994");
    expect(displayBirthDate("1994-04-01")).toBe("01/04/1994");
    expect(displayBirthDate(null)).toBe("");
  });

  it("aceita dd/mm/aaaa, ddmmaaaa e aaaa-mm-dd; recusa data impossível ou futura", () => {
    expect(normalizeBirthInput("01/04/1994")).toBe("01/04/1994");
    expect(normalizeBirthInput("01041994")).toBe("01/04/1994");
    expect(normalizeBirthInput("1994-04-01")).toBe("01/04/1994");
    expect(normalizeBirthInput("31/02/1994")).toBeNull();
    expect(normalizeBirthInput("01/01/2999")).toBeNull();
  });
});
