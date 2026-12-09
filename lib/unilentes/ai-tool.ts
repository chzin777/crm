import "server-only";
import { consultarUnilentesPedidos, UnilentesApiError } from "./unilentes-service";
import type { UnilentesDataTipo, UnilentesQueryParams, UnilentesRomaneioFilter } from "./types";

/**
 * Definição da ferramenta da IA (OpenAI Function Calling) para consulta de pedidos da Unilentes.
 */
export const CONSULTAR_PEDIDO_UNILENTES_TOOL = {
  type: "function" as const,
  function: {
    name: "consultar_pedido_unilentes",
    description:
      "Consulta o andamento, status de produção, previsão de entrega, envio de romaneio para a loja, notas fiscais e situação de pedidos de lentes/laboratório da Unilentes para as Óticas Brasil. Use quando o cliente ou atendente perguntar sobre pedido de laboratório, lentes em produção, previsão de entrega, se o óculos/lente já saiu da fábrica ou se já foi despachado para a loja. Quando o cliente pergunta do próprio óculos (\"ficou pronto?\"), chame sem argumentos: a consulta usa o CPF do cadastro dele.",
    parameters: {
      type: "object",
      properties: {
        cpf: {
          type: "string",
          description: "CPF do titular da compra informado pelo cliente na conversa (só números). Sem ele, a consulta usa o CPF do cadastro ou o ligado ao telefone.",
        },
        id_pedido: {
          type: "string",
          description: "Número ou identificador do pedido específico na Unilentes (ex.: '123456').",
        },
        tipo_data: {
          type: "string",
          enum: ["prazo_entrega", "data_emissao", "data_saida"],
          description: "Tipo de data para filtro por período. Padrão: 'prazo_entrega'.",
        },
        data_inicio: {
          type: "string",
          description: "Data inicial no formato YYYY-MM-DD (ex.: '2026-03-01'). Obrigatória ao buscar por período.",
        },
        data_fim: {
          type: "string",
          description: "Data final no formato YYYY-MM-DD (ex.: '2026-03-31'). Obrigatória ao buscar por período.",
        },
        codigo_cliente: {
          type: "string",
          description: "Código da loja/filial nas Óticas Brasil (opcional).",
        },
        romaneio: {
          type: "string",
          enum: ["emitido", "pendente"],
          description: "Filtrar por status do romaneio: 'emitido' (já despachado para a loja) ou 'pendente' (ainda não enviado).",
        },
      },
      additionalProperties: false,
    },
  },
};

/**
 * Executa a ferramenta da IA com isolamento de segurança e formatação amigável.
 * Garante que chaves de API nunca sejam expostas.
 */
export async function runConsultarPedidoUnilentes(args: Record<string, unknown>) {
  try {
    const idPedido =
      typeof args.id_pedido === "string" && args.id_pedido.trim()
        ? args.id_pedido.trim()
        : typeof args.id_pedido === "number"
        ? String(args.id_pedido)
        : undefined;

    const dataInicio = typeof args.data_inicio === "string" ? args.data_inicio.trim() : undefined;
    const dataFim = typeof args.data_fim === "string" ? args.data_fim.trim() : undefined;
    const tipoData: UnilentesDataTipo =
      args.tipo_data === "data_emissao" || args.tipo_data === "data_saida"
        ? args.tipo_data
        : "prazo_entrega";

    const codigoCliente =
      typeof args.codigo_cliente === "string" && args.codigo_cliente.trim()
        ? args.codigo_cliente.trim()
        : typeof args.codigo_cliente === "number"
        ? String(args.codigo_cliente)
        : undefined;

    const romaneio =
      args.romaneio === "emitido" || args.romaneio === "pendente"
        ? (args.romaneio as UnilentesRomaneioFilter)
        : undefined;

    const queryParams: UnilentesQueryParams = {
      id_pedido: idPedido,
      codigo_cliente: codigoCliente,
      romaneio,
    };

    if (dataInicio && dataFim) {
      if (tipoData === "data_emissao") {
        queryParams.data_emissao_inicio = dataInicio;
        queryParams.data_emissao_fim = dataFim;
      } else if (tipoData === "data_saida") {
        queryParams.data_saida_inicio = dataInicio;
        queryParams.data_saida_fim = dataFim;
      } else {
        queryParams.prazo_entrega_inicio = dataInicio;
        queryParams.prazo_entrega_fim = dataFim;
      }
    } else if (dataInicio || dataFim) {
      return {
        sucesso: false,
        erro: "Para buscar por período, informe tanto a data_inicio quanto a data_fim no formato YYYY-MM-DD.",
        orientacao: "Peça o período completo ou o número do pedido para consultar.",
      };
    }

    const result = await consultarUnilentesPedidos(queryParams);

    return {
      sucesso: true,
      total: result.total,
      resumo: result.resumo_texto,
      pedidos: result.pedidos.map((p) => ({
        id_pedido: p.id_pedido,
        loja: p.codigo_cliente,
        situacao: p.situacao_descricao,
        em_producao: p.em_producao,
        status_producao: p.status_producao,
        status_envio: p.status_envio,
        romaneio_emitido: p.romaneio_emitido,
        previsao_entrega: p.previsao_entrega,
        notas_fiscais: p.notas_fiscais_formatadas,
        valor_total: p.valor_total_formatado,
        paciente: p.paciente,
        lentes: p.lentes,
        armacao: p.armacao,
      })),
      orientacao:
        result.total > 0
          ? "Responda de forma acolhedora, clara e objetiva com os dados do pedido (situação no laboratório, se já saiu da fábrica, se foi enviado via romaneio para a loja e previsão de entrega)."
          : "Nenhum pedido encontrado na Unilentes com esses critérios. Informe com gentileza e pergunte se a pessoa tem o número da ordem de serviço ou outra data para verificar.",
    };
  } catch (error) {
    const message =
      error instanceof UnilentesApiError
        ? error.message
        : error instanceof Error
        ? error.message
        : "Erro inesperado ao consultar a API da Unilentes.";

    return {
      sucesso: false,
      erro: message,
      orientacao:
        "Houve uma falha ao consultar o laboratório da Unilentes no momento. Informe ao usuário que o sistema de pedidos de laboratório não respondeu e oriente-o a tentar novamente em alguns minutos ou confirmar os dados.",
    };
  }
}
