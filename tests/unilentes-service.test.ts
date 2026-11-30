import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import {
  consultarUnilentesPedidos,
  countDaysInclusive,
  executeUnilentesRequest,
  formatBrlCurrency,
  formatUnilentesOrdersSummary,
  normalizeUnilentesPedido,
  parseIsoDateUtc,
  parseNotasFiscais,
  parseSafeNumber,
  partitionDateRange,
  UnilentesApiError,
  validateAndNormalizeParams,
} from "@/lib/unilentes/unilentes-service";
import {
  CONSULTAR_PEDIDO_UNILENTES_TOOL,
  runConsultarPedidoUnilentes,
} from "@/lib/unilentes/ai-tool";
import type { RawUnilentesPedido } from "@/lib/unilentes/types";

describe("Unilentes Service - 1. Validação de filtros e datas", () => {
  it("rejeita chamada sem id_pedido e sem par de datas", () => {
    expect(() => validateAndNormalizeParams({})).toThrow(UnilentesApiError);
    expect(() => validateAndNormalizeParams({})).toThrow(
      /Informe o número do pedido \('id_pedido'\) ou um período/i
    );
  });

  it("aceita consulta válida apenas com id_pedido", () => {
    const res = validateAndNormalizeParams({ id_pedido: "123456" });
    expect(res.idPedido).toBe("123456");
    expect(res.datePair).toBeUndefined();
  });

  it("aceita id_pedido numérico convertendo para string", () => {
    const res = validateAndNormalizeParams({ id_pedido: 987654 });
    expect(res.idPedido).toBe("987654");
  });

  it("rejeita quando apenas início ou apenas fim do período é informado", () => {
    expect(() =>
      validateAndNormalizeParams({ prazo_entrega_inicio: "2026-03-01" })
    ).toThrow(/Filtro de período incompleto para 'prazo_entrega'/i);

    expect(() =>
      validateAndNormalizeParams({ data_emissao_fim: "2026-03-31" })
    ).toThrow(/Filtro de período incompleto para 'data_emissao'/i);

    expect(() =>
      validateAndNormalizeParams({ data_saida_inicio: "2026-03-15" })
    ).toThrow(/Filtro de período incompleto para 'data_saida'/i);
  });

  it("rejeita datas com formato inválido ou inexistentes no calendário", () => {
    expect(() =>
      validateAndNormalizeParams({
        prazo_entrega_inicio: "01/03/2026",
        prazo_entrega_fim: "31/03/2026",
      })
    ).toThrow(/Data inválida no período/i);

    expect(() =>
      validateAndNormalizeParams({
        prazo_entrega_inicio: "2026-02-31",
        prazo_entrega_fim: "2026-03-10",
      })
    ).toThrow(/Data de calendário inexistente/i);
  });

  it("rejeita quando data de início é maior que a data de fim", () => {
    expect(() =>
      validateAndNormalizeParams({
        prazo_entrega_inicio: "2026-03-25",
        prazo_entrega_fim: "2026-03-10",
      })
    ).toThrow(/a data de início \(2026-03-25\) não pode ser maior que a data de fim \(2026-03-10\)/i);
  });

  it("valida e normaliza filtros opcionais (codigo_cliente e romaneio)", () => {
    const res = validateAndNormalizeParams({
      id_pedido: "100",
      codigo_cliente: "LJ-05",
      romaneio: "emitido",
    });
    expect(res.codigoCliente).toBe("LJ-05");
    expect(res.romaneio).toBe("emitido");

    const resPendente = validateAndNormalizeParams({
      id_pedido: "100",
      romaneio: "pendente",
    });
    expect(resPendente.romaneio).toBe("pendente");

    expect(() =>
      validateAndNormalizeParams({
        id_pedido: "100",
        // @ts-expect-error teste com valor inválido
        romaneio: "invalido",
      })
    ).toThrow(/Filtro de romaneio inválido/i);
  });
});

describe("Unilentes Service - 2. Particionamento de intervalos e deduplicação", () => {
  it("calcula dias inclusivos corretamente", () => {
    expect(countDaysInclusive("2026-01-01", "2026-01-01")).toBe(1);
    expect(countDaysInclusive("2026-01-01", "2026-01-10")).toBe(10);
    expect(countDaysInclusive("2026-01-01", "2026-04-02")).toBe(92);
    expect(countDaysInclusive("2026-01-01", "2026-04-03")).toBe(93);
  });

  it("intervalo de até 92 dias gera apenas 1 janela", () => {
    const windowsExact = partitionDateRange("2026-01-01", "2026-04-02", 92);
    expect(windowsExact).toHaveLength(1);
    expect(windowsExact[0]).toEqual({ inicio: "2026-01-01", fim: "2026-04-02" });
  });

  it("intervalo de 93 dias é particionado em 2 janelas contíguas sem buracos nem sobreposição", () => {
    const windows = partitionDateRange("2026-01-01", "2026-04-03", 92);
    expect(windows).toHaveLength(2);
    expect(windows[0]).toEqual({ inicio: "2026-01-01", fim: "2026-04-02" });
    expect(windows[1]).toEqual({ inicio: "2026-04-03", fim: "2026-04-03" });

    // Verifica que não há sobreposição
    expect(parseIsoDateUtc(windows[1].inicio).getTime()).toBe(
      parseIsoDateUtc(windows[0].fim).getTime() + 86_400_000
    );
  });

  it("intervalo longo de 6 meses (181 dias) é dividido em 2 janelas de até 92 dias", () => {
    const windows = partitionDateRange("2026-01-01", "2026-06-30", 92);
    expect(windows.length).toBe(2);
    expect(countDaysInclusive(windows[0].inicio, windows[0].fim)).toBe(92);
    expect(countDaysInclusive(windows[1].inicio, windows[1].fim)).toBeLessThanOrEqual(92);
    expect(windows[windows.length - 1].fim).toBe("2026-06-30");
  });

  it("consolida resultados de múltiplas janelas e deduplica por id_pedido", async () => {
    const calls: Array<Record<string, unknown>> = [];

    const mockFetch = vi.fn().mockImplementation(async (_url, init) => {
      const payload = JSON.parse(init.body);
      calls.push(payload);

      // Simula que na primeira janela veio o pedido 101 e 102
      if (payload.prazo_entrega_inicio === "2026-01-01") {
        return new Response(
          JSON.stringify({
            sucesso: 1,
            dados: [
              { id_pedido: "101", situacao: "F", romaneio_emitido: "S", prazo_entrega: "2026-02-10" },
              { id_pedido: "102", situacao: "A", romaneio_emitido: "N", prazo_entrega: "2026-03-01" },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      // Na segunda janela veio o pedido 102 (repetido na borda) e o novo 103
      return new Response(
        JSON.stringify({
          sucesso: 1,
          dados: [
            { id_pedido: "102", situacao: "A", romaneio_emitido: "N", prazo_entrega: "2026-03-01" },
            { id_pedido: "103", situacao: "B", romaneio_emitido: "S", prazo_entrega: "2026-05-15" },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const result = await consultarUnilentesPedidos(
      {
        prazo_entrega_inicio: "2026-01-01",
        prazo_entrega_fim: "2026-05-30", // > 92 dias -> 2 chamadas
      },
      { apiKey: "test-key-123", fetchFn: mockFetch }
    );

    expect(calls).toHaveLength(2);
    expect(result.janelas_consultadas).toBe(2);
    // 3 pedidos únicos (101, 102, 103), sem duplicar o 102
    expect(result.total).toBe(3);
    const ids = result.pedidos.map((p) => p.id_pedido);
    expect(ids).toEqual(["103", "102", "101"]); // ordenado por prazo decrescente
  });
});

describe("Unilentes Service - 3. Interpretação e normalização de campos", () => {
  it("interpreta romaneio_emitido === 'S' com data e hora como enviado para a loja", () => {
    const raw: RawUnilentesPedido = {
      id_pedido: "5551",
      situacao: "F",
      romaneio_emitido: "S",
      data_romaneio: "2026-03-20",
      hora_romaneio: "14:45",
      data_saida: "2026-03-19",
      prazo_entrega: "2026-03-22",
    };

    const norm = normalizeUnilentesPedido(raw);
    expect(norm.romaneio_emitido).toBe(true);
    expect(norm.status_envio).toBe("Enviado para a loja via romaneio em 2026-03-20 às 14:45");
    expect(norm.em_producao).toBe(false);
    expect(norm.status_producao).toBe("Saiu da fábrica em 2026-03-19");
  });

  it("interpreta data_saida vazia como ainda em produção/sem saída da fábrica", () => {
    const raw: RawUnilentesPedido = {
      id_pedido: "5552",
      situacao: "A",
      romaneio_emitido: "N",
      data_saida: "",
    };

    const norm = normalizeUnilentesPedido(raw);
    expect(norm.em_producao).toBe(true);
    expect(norm.data_saida).toBeNull();
    expect(norm.status_producao).toBe("Em produção / Sem saída da fábrica");
    expect(norm.romaneio_emitido).toBe(false);
    expect(norm.status_envio).toBe("Romaneio pendente (não enviado para a loja)");
  });

  it("mapeia situações: A (Aberto), B (Baixado), C (Cancelado), F (Faturado)", () => {
    expect(normalizeUnilentesPedido({ situacao: "A" }).situacao_descricao).toBe(
      "Aberto (Em produção no laboratório)"
    );
    expect(normalizeUnilentesPedido({ situacao: "B" }).situacao_descricao).toBe(
      "Baixado (Concluído)"
    );
    expect(normalizeUnilentesPedido({ situacao: "C" }).situacao_descricao).toBe(
      "Cancelado"
    );
    expect(normalizeUnilentesPedido({ situacao: "F" }).situacao_descricao).toBe(
      "Faturado"
    );
  });

  it("converte notas fiscais nos múltiplos formatos possíveis (array de objetos, array de strings, string, vazia)", () => {
    expect(parseNotasFiscais("")).toEqual([]);
    expect(parseNotasFiscais(null)).toEqual([]);

    // Array de objetos
    const nfObj = parseNotasFiscais([
      { numero: "12345", serie: "1", chave: "CHAVE123", valor: "350.50" },
      { nfe: "67890", serie: "2" },
    ]);
    expect(nfObj).toHaveLength(2);
    expect(nfObj[0]).toEqual({
      numero: "12345",
      serie: "1",
      chave: "CHAVE123",
      data: undefined,
      valor: 350.5,
    });
    expect(nfObj[1].numero).toBe("67890");

    // Array de strings / números
    const nfStrings = parseNotasFiscais(["9901", 9902]);
    expect(nfStrings).toEqual([{ numero: "9901" }, { numero: "9902" }]);

    // String separada por vírgula
    const nfComma = parseNotasFiscais("8810, 8811; 8812");
    expect(nfComma).toEqual([{ numero: "8810" }, { numero: "8811" }, { numero: "8812" }]);
  });

  it("trata campos numéricos e monetários com segurança preservando string vazia e formatos pt-BR", () => {
    expect(parseSafeNumber("")).toBeNull();
    expect(parseSafeNumber(null)).toBeNull();
    expect(parseSafeNumber("0")).toBe(0);
    expect(parseSafeNumber("150.25")).toBe(150.25);
    expect(parseSafeNumber("1.250,75")).toBe(1250.75);
    expect(parseSafeNumber("R$ 499,90")).toBe(499.9);
    expect(parseSafeNumber(100)).toBe(100);

    expect(formatBrlCurrency(1250.75)).toContain("1.250,75");
    expect(formatBrlCurrency(null)).toBeNull();
  });
});

describe("Unilentes Service - 4. Tratamento de respostas e erros HTTP da API", () => {
  it("envia X-API-Key nos cabeçalhos e valida sucesso === 1", async () => {
    let capturedHeaders: HeadersInit | undefined;

    const mockFetch = vi.fn().mockImplementation(async (_url, init) => {
      capturedHeaders = init.headers;
      return new Response(
        JSON.stringify({
          sucesso: 1,
          dados: [
            {
              id_pedido: "9001",
              codigo_cliente: "010",
              situacao: "F",
              romaneio_emitido: "S",
              data_saida: "2026-03-25",
              prazo_entrega: "2026-03-28",
              valor_total: "280.00",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const result = await consultarUnilentesPedidos(
      { id_pedido: "9001" },
      { apiKey: "minha-chave-secreta", fetchFn: mockFetch }
    );

    expect(result.sucesso).toBe(true);
    expect(result.total).toBe(1);
    expect((capturedHeaders as Record<string, string>)["X-API-Key"]).toBe("minha-chave-secreta");
    expect((capturedHeaders as Record<string, string>)["Content-Type"]).toBe("application/json");

    // Garante que a chave não aparece no resumo de texto nem no resultado retornado
    expect(result.resumo_texto).not.toContain("minha-chave-secreta");
    expect(JSON.stringify(result)).not.toContain("minha-chave-secreta");
  });

  it("trata sucesso === 0 com mensagem amigável", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          sucesso: 0,
          mensagem: "Loja não autorizada para este período.",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    await expect(
      consultarUnilentesPedidos(
        { id_pedido: "999" },
        { apiKey: "key", fetchFn: mockFetch }
      )
    ).rejects.toThrow(/Loja não autorizada para este período/i);
  });

  it("trata HTTP 400 com mensagem clara", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          sucesso: 0,
          mensagem: "Parâmetro id_pedido não encontrado na base de dados.",
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      )
    );

    await expect(
      executeUnilentesRequest({ id_pedido: "0" }, "key", mockFetch)
    ).rejects.toThrow(/Erro 400 da Unilentes/i);
  });

  it("trata HTTP 403 (chave inválida ou não autorizada)", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ erro: "Forbidden" }), { status: 403 })
    );

    await expect(
      executeUnilentesRequest({ id_pedido: "123" }, "wrong-key", mockFetch)
    ).rejects.toThrow(/Acesso negado pela API da Unilentes/i);
  });

  it("trata HTTP 404 (pedido não encontrado)", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ erro: "Not Found" }), { status: 404 })
    );

    await expect(
      executeUnilentesRequest({ id_pedido: "9999999" }, "key", mockFetch)
    ).rejects.toThrow(/Pedido ou recurso não encontrado na API da Unilentes/i);
  });

  it("trata HTTP 503 (serviço indisponível)", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response("Service Unavailable", { status: 503 })
    );

    await expect(
      executeUnilentesRequest({ id_pedido: "123" }, "key", mockFetch)
    ).rejects.toThrow(/API da Unilentes está temporariamente indisponível/i);
  });
});

describe("Unilentes Service - 5. Tool / Ferramenta para IA", () => {
  it("possui definição OpenAI compatível e documentada", () => {
    expect(CONSULTAR_PEDIDO_UNILENTES_TOOL.type).toBe("function");
    expect(CONSULTAR_PEDIDO_UNILENTES_TOOL.function.name).toBe("consultar_pedido_unilentes");
    expect(CONSULTAR_PEDIDO_UNILENTES_TOOL.function.description).toContain("Unilentes");
    expect(CONSULTAR_PEDIDO_UNILENTES_TOOL.function.parameters.properties).toHaveProperty("id_pedido");
    expect(CONSULTAR_PEDIDO_UNILENTES_TOOL.function.parameters.properties).toHaveProperty("tipo_data");
    expect(CONSULTAR_PEDIDO_UNILENTES_TOOL.function.parameters.properties).toHaveProperty("data_inicio");
    expect(CONSULTAR_PEDIDO_UNILENTES_TOOL.function.parameters.properties).toHaveProperty("data_fim");
  });

  it("executa busca com sucesso e formata resumo amigável em português para a IA", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            sucesso: 1,
            dados: [
              {
                id_pedido: "7701",
                codigo_cliente: "LJ-01",
                situacao: "F",
                romaneio_emitido: "S",
                data_romaneio: "2026-03-24",
                hora_romaneio: "10:15",
                data_saida: "2026-03-23",
                prazo_entrega: "2026-03-26",
                notas_fiscais: [{ numero: "54321", serie: "1", valor: "420.00" }],
                valor_total: "420.00",
                paciente: "Maria Oliveira",
                lentes: "Multifocal Digital Antirreflexo",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
    );

    process.env.UNILENTES_API_KEY = "test-ai-tool-key";

    const toolResult = await runConsultarPedidoUnilentes({ id_pedido: "7701" });
    expect(toolResult.sucesso).toBe(true);
    expect(toolResult.total).toBe(1);
    expect(toolResult.resumo).toContain("Pedido #7701");
    expect(toolResult.resumo).toContain("Faturado");
    expect(toolResult.resumo).toContain("Saiu da fábrica em 2026-03-23");
    expect(toolResult.resumo).toContain("Enviado para a loja via romaneio em 2026-03-24 às 10:15");
    expect(toolResult.resumo).toContain("Previsão de entrega: 2026-03-26");
    if (toolResult.sucesso && toolResult.pedidos) {
      expect(toolResult.pedidos[0].paciente).toBe("Maria Oliveira");
      expect(toolResult.pedidos[0].lentes).toBe("Multifocal Digital Antirreflexo");
    }

    // Verifica que a chave nunca vaza
    expect(JSON.stringify(toolResult)).not.toContain("test-ai-tool-key");
  });

  it("retorna objeto amigável para a IA quando período estiver incompleto", async () => {
    const toolResult = await runConsultarPedidoUnilentes({
      data_inicio: "2026-03-01",
      // sem data_fim
    });
    expect(toolResult.sucesso).toBe(false);
    expect(toolResult.erro).toContain("informe tanto a data_inicio quanto a data_fim");
    expect(toolResult.orientacao).toBeDefined();
  });

  it("retorna objeto amigável para a IA em caso de falha de serviço ou de validação", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("Service Unavailable", { status: 503 }))
    );

    const toolResult = await runConsultarPedidoUnilentes({ id_pedido: "888" });
    expect(toolResult.sucesso).toBe(false);
    expect(toolResult.erro).toContain("503");
    expect(toolResult.orientacao).toContain("Houve uma falha ao consultar o laboratório");
  });
});
