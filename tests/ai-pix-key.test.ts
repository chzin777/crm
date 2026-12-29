import { describe, expect, it } from "vitest";
import { sendBubbles } from "@/lib/ai/bubbles";
import { hasPixKey, receivedPixKey } from "@/lib/ai/pix-key";
import { SEED_MODULES } from "./helpers/prompt-seed";

const company = (text: string) => ({ fromCustomer: false, text });
const customer = (text: string) => ({ fromCustomer: true, text });

describe("chave Pix pedida para devolução", () => {
  it("reconhece telefone, CPF, CNPJ, e-mail e chave aleatória", () => {
    for (const key of ["47988385115", "(47) 98838-5115", "+55 47 98838-5115", "123.456.789-09", "12.345.678/0001-90", "maria@exemplo.com.br", "123e4567-e89b-12d3-a456-426614174000"]) expect(hasPixKey(key), key).toBe(true);
    for (const text of ["Pix", "titular é Maria da Silva", "R$ 388,00", "dia 30/12"]) expect(hasPixKey(text), text).toBe(false);
  });

  it("cliente manda titular, \"Pix\" e o número em partes: a chave conta como recebida", () => {
    const start = [company("Você pode responder com a sua chave Pix e o nome do titular?"), customer("Ola, titular é Maria"), customer("Pix")];
    expect(receivedPixKey(start)).toBe(false);
    expect(receivedPixKey([...start, company("Falta só a sua chave Pix."), customer("47988385115")])).toBe(true);
  });

  it("número sem ninguém ter pedido a chave não conta", () => {
    expect(receivedPixKey([customer("47988385115"), company("Qual modelo você procura?")])).toBe(false);
    expect(receivedPixKey([customer("47988385115"), company("Me manda sua chave Pix?")])).toBe(false);
  });
});

describe("cliente escreve entre uma bolha e outra", () => {
  const send = async (parts: string[], wrote: boolean) => {
    const sent: string[] = [];
    const push = async (text: string) => void sent.push(text);
    const count = await sendBubbles(parts, { sendFirst: push, sendNext: push, sleep: async () => undefined, customerWrote: async () => wrote });
    expect(count).toBe(sent.length);
    return sent;
  };

  it("a pergunta que faltava não sai; sem mensagem nova, sai", async () => {
    const parts = ["Falta só a sua chave Pix.", "Pode me enviar a chave Pix, por favor?"];
    expect(await send(parts, true)).toEqual([parts[0]]);
    expect(await send(parts, false)).toEqual(parts);
  });

  it("bolha com informação sai mesmo assim", async () => {
    const parts = ["Temos sim.", "A loja abre às 9h."];
    expect(await send(parts, true)).toEqual(parts);
  });
});

it("instrução de dados pedidos entra sempre no prompt", () => {
  expect(SEED_MODULES.find((item) => item.slug === "dados-pedidos")).toMatchObject({ alwaysInclude: true, isActive: true });
});
