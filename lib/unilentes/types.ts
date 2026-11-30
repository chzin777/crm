/**
 * Tipos e contratos da API de Pedidos da Unilentes
 * Endpoint: POST https://api.unilentes.com.br/api/oticas-brasil/pedidos
 */

export type UnilentesSituacao = "A" | "B" | "C" | "F";

export type UnilentesRomaneioFilter = "emitido" | "pendente";

export type UnilentesDataTipo = "prazo_entrega" | "data_emissao" | "data_saida";

export type UnilentesNotaFiscal = {
  numero: string;
  serie?: string;
  chave?: string;
  data?: string;
  valor?: number | null;
};

/**
 * Payload bruto retornado pela API da Unilentes.
 * Campos vazios vêm como string vazia (""), não null.
 */
export type RawUnilentesPedido = {
  id_pedido?: string | number;
  codigo_cliente?: string | number;
  nome_cliente?: string;
  loja?: string;
  situacao?: string;
  romaneio_emitido?: string; // "S" | "N" | ""
  data_romaneio?: string;
  hora_romaneio?: string;
  data_saida?: string;
  data_emissao?: string;
  prazo_entrega?: string;
  notas_fiscais?: unknown;
  valor_total?: string | number;
  valor_liquido?: string | number;
  valor_desconto?: string | number;
  quantidade?: string | number;
  paciente?: string;
  nome_paciente?: string;
  armacao?: string;
  lentes?: string;
  descricao_lentes?: string;
  observacao?: string;
  [key: string]: unknown;
};

/**
 * Pedido Unilentes normalizado e enriquecido com interpretação de status de negócio.
 */
export type UnilentesPedido = {
  id_pedido: string;
  codigo_cliente: string;
  nome_cliente: string;
  /** Situação crua ('A', 'B', 'C', 'F' ou texto retornado) */
  situacao: string;
  /** Descrição legível da situação ('Aberto', 'Baixado', 'Cancelado', 'Faturado') */
  situacao_descricao: string;
  /** True se o pedido ainda não saiu da fábrica */
  em_producao: boolean;
  /** Data em que saiu da fábrica, ou null se ainda não saiu */
  data_saida: string | null;
  /** Resumo legível do status de produção (ex.: 'Saiu da fábrica em 2026-03-25' ou 'Em produção / Sem saída da fábrica') */
  status_producao: string;
  /** True se romaneio foi emitido ('S') */
  romaneio_emitido: boolean;
  data_romaneio: string | null;
  hora_romaneio: string | null;
  /** Resumo legível do envio à loja via romaneio */
  status_envio: string;
  data_emissao: string | null;
  prazo_entrega: string | null;
  previsao_entrega: string;
  notas_fiscais: UnilentesNotaFiscal[];
  notas_fiscais_formatadas: string[];
  valor_total: number | null;
  valor_total_formatado: string | null;
  valor_liquido: number | null;
  valor_liquido_formatado: string | null;
  paciente: string | null;
  lentes: string | null;
  armacao: string | null;
  observacao: string | null;
  raw: Record<string, unknown>;
};

export type UnilentesQueryParams = {
  id_pedido?: string | number | null;
  data_emissao_inicio?: string | null;
  data_emissao_fim?: string | null;
  data_saida_inicio?: string | null;
  data_saida_fim?: string | null;
  prazo_entrega_inicio?: string | null;
  prazo_entrega_fim?: string | null;
  codigo_cliente?: string | number | null;
  romaneio?: UnilentesRomaneioFilter | null;
};

export type UnilentesQueryResult = {
  sucesso: boolean;
  total: number;
  pedidos: UnilentesPedido[];
  resumo_texto: string;
  janelas_consultadas?: number;
  mensagem?: string;
  erro?: string;
};
