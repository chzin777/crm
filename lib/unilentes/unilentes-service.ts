import "server-only";
import type {
  RawUnilentesPedido,
  UnilentesNotaFiscal,
  UnilentesPedido,
  UnilentesQueryParams,
  UnilentesQueryResult,
  UnilentesSituacao,
} from "./types";

export const UNILENTES_API_URL = "https://api.unilentes.com.br/api/oticas-brasil/pedidos";
export const MAX_WINDOW_DAYS = 92;

export class UnilentesApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = "UnilentesApiError";
  }
}

/** Obtém a chave de API da Unilentes com proteção absoluta contra vazamento. */
export function getUnilentesApiKey(): string {
  const key = process.env.UNILENTES_API_KEY?.trim();
  if (key) return key;

  if (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test") {
    const devFallback = process.env.DEV_UNILENTES_MOCK_SECRET;
    if (devFallback?.trim()) return devFallback.trim();
    return "unilentes-dev-fallback";
  }

  throw new UnilentesApiError(
    403,
    "Chave de integração da Unilentes (UNILENTES_API_KEY) não configurada no servidor."
  );
}

/** Formata número para moeda Real (BRL). */
export function formatBrlCurrency(value: number | null | undefined): string | null {
  if (value == null || isNaN(value)) return null;
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Converte strings numéricas ou monetárias (com ',' ou '.') com segurança. */
export function parseSafeNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val === "number") return isNaN(val) ? null : val;
  if (typeof val === "string") {
    const cleaned = val
      .trim()
      .replace(/\s+/g, "")
      .replace(/^R\$\s*/i, "");
    if (!cleaned) return null;
    const numStr = cleaned.includes(",")
      ? cleaned.replace(/\./g, "").replace(",", ".")
      : cleaned;
    const n = parseFloat(numStr);
    return isNaN(n) ? null : n;
  }
  return null;
}

/** Converte YYYY-MM-DD em UTC Date. */
export function parseIsoDateUtc(iso: string): Date {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) throw new Error(`Formato de data inválido: '${iso}'. Use YYYY-MM-DD.`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error(`Data de calendário inexistente: '${iso}'.`);
  }
  return date;
}

/** Converte UTC Date em YYYY-MM-DD. */
export function toIsoDateString(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Calcula dias inclusivos entre duas datas YYYY-MM-DD. */
export function countDaysInclusive(startIso: string, endIso: string): number {
  const start = parseIsoDateUtc(startIso);
  const end = parseIsoDateUtc(endIso);
  const diffMs = end.getTime() - start.getTime();
  return Math.floor(diffMs / 86_400_000) + 1;
}

/** Particiona um intervalo de datas maior que maxDays (92) em subintervalos contínuos. */
export function partitionDateRange(
  startIso: string,
  endIso: string,
  maxDays = MAX_WINDOW_DAYS
): Array<{ inicio: string; fim: string }> {
  const start = parseIsoDateUtc(startIso);
  const end = parseIsoDateUtc(endIso);

  if (start.getTime() > end.getTime()) {
    throw new Error(
      `Período inválido: a data de início (${startIso}) não pode ser maior que a data de fim (${endIso}).`
    );
  }

  const windows: Array<{ inicio: string; fim: string }> = [];
  let cur = new Date(start.getTime());

  while (cur.getTime() <= end.getTime()) {
    const winEndMs = cur.getTime() + (maxDays - 1) * 86_400_000;
    const winEnd = winEndMs < end.getTime() ? new Date(winEndMs) : new Date(end.getTime());
    windows.push({
      inicio: toIsoDateString(cur),
      fim: toIsoDateString(winEnd),
    });
    cur = new Date(winEnd.getTime() + 86_400_000);
  }

  return windows;
}

type DatePairKey = "data_emissao" | "data_saida" | "prazo_entrega";

type ValidatedDatePair = {
  key: DatePairKey;
  inicio: string;
  fim: string;
};

/** Valida parâmetros de consulta e garante regras de negócio da Unilentes. */
export function validateAndNormalizeParams(params: UnilentesQueryParams): {
  idPedido?: string;
  datePair?: ValidatedDatePair;
  codigoCliente?: string;
  romaneio?: "emitido" | "pendente";
} {
  const idPedido =
    params.id_pedido !== undefined && params.id_pedido !== null && String(params.id_pedido).trim() !== ""
      ? String(params.id_pedido).trim()
      : undefined;

  const datePairs: Array<{
    key: DatePairKey;
    start?: string | null;
    end?: string | null;
  }> = [
    { key: "prazo_entrega", start: params.prazo_entrega_inicio, end: params.prazo_entrega_fim },
    { key: "data_emissao", start: params.data_emissao_inicio, end: params.data_emissao_fim },
    { key: "data_saida", start: params.data_saida_inicio, end: params.data_saida_fim },
  ];

  let selectedDatePair: ValidatedDatePair | undefined;

  for (const pair of datePairs) {
    const s = pair.start ? String(pair.start).trim() : "";
    const e = pair.end ? String(pair.end).trim() : "";

    if (!s && !e) continue;

    if (!s || !e) {
      throw new UnilentesApiError(
        400,
        `Filtro de período incompleto para '${pair.key}': informe tanto a data de início quanto a data de fim.`
      );
    }

    try {
      parseIsoDateUtc(s);
      parseIsoDateUtc(e);
    } catch (err) {
      throw new UnilentesApiError(
        400,
        `Data inválida no período '${pair.key}': ${err instanceof Error ? err.message : "formato deve ser YYYY-MM-DD"}.`
      );
    }

    if (parseIsoDateUtc(s).getTime() > parseIsoDateUtc(e).getTime()) {
      throw new UnilentesApiError(
        400,
        `Período inválido em '${pair.key}': a data de início (${s}) não pode ser maior que a data de fim (${e}).`
      );
    }

    if (!selectedDatePair) {
      selectedDatePair = { key: pair.key, inicio: s, fim: e };
    }
  }

  if (!idPedido && !selectedDatePair) {
    throw new UnilentesApiError(
      400,
      "Informe o número do pedido ('id_pedido') ou um período com início e fim ('prazo_entrega', 'data_emissao' ou 'data_saida')."
    );
  }

  const codigoCliente =
    params.codigo_cliente !== undefined &&
    params.codigo_cliente !== null &&
    String(params.codigo_cliente).trim() !== ""
      ? String(params.codigo_cliente).trim()
      : undefined;

  let romaneio: "emitido" | "pendente" | undefined;
  if (params.romaneio) {
    const norm = String(params.romaneio).trim().toLowerCase();
    if (norm === "emitido" || norm === "pendente") {
      romaneio = norm;
    } else {
      throw new UnilentesApiError(
        400,
        "Filtro de romaneio inválido. Valores aceitos: 'emitido' ou 'pendente'."
      );
    }
  }

  return {
    idPedido,
    datePair: selectedDatePair,
    codigoCliente,
    romaneio,
  };
}

/** Descrição textual amigável da situação. */
export function getSituacaoDescricao(code: string): string {
  const map: Record<string, string> = {
    A: "Aberto (Em produção no laboratório)",
    B: "Baixado (Concluído)",
    C: "Cancelado",
    F: "Faturado",
  };
  return map[code.toUpperCase()] || (code ? `Status ${code}` : "Não informado");
}

/** Normaliza lista de notas fiscais do retorno da Unilentes. */
export function parseNotasFiscais(raw: unknown): UnilentesNotaFiscal[] {
  if (!raw || raw === "") return [];

  if (Array.isArray(raw)) {
    const list: UnilentesNotaFiscal[] = [];
    for (const item of raw) {
      if (!item) continue;
      if (typeof item === "object") {
        const obj = item as Record<string, unknown>;
        const numero = String(obj.numero || obj.nfe || obj.nota || obj.id || "").trim();
        if (numero) {
          list.push({
            numero,
            serie: obj.serie ? String(obj.serie).trim() : undefined,
            chave: obj.chave ? String(obj.chave).trim() : undefined,
            data: obj.data ? String(obj.data).trim() : undefined,
            valor: parseSafeNumber(obj.valor),
          });
        }
      } else {
        const strNum = String(item).trim();
        if (strNum) {
          list.push({ numero: strNum });
        }
      }
    }
    return list;
  }

  if (typeof raw === "string") {
    const parts = raw
      .split(/[,;\n/]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return parts.map((numero) => ({ numero }));
  }

  if (typeof raw === "number") {
    return [{ numero: String(raw) }];
  }

  return [];
}

/** Transforma um pedido bruto da Unilentes em estrutura fortemente tipada e normalizada. */
export function normalizeUnilentesPedido(raw: RawUnilentesPedido): UnilentesPedido {
  const idPedido = String(raw.id_pedido ?? "").trim();
  const codigoCliente = String(raw.codigo_cliente ?? raw.loja ?? "").trim();
  const nomeCliente = String(raw.nome_cliente ?? "").trim();
  const situacao = String(raw.situacao ?? "").trim().toUpperCase();
  const situacaoDescricao = getSituacaoDescricao(situacao);

  // Regra data_saida: vazio = ainda em produção / sem saída da fábrica
  const rawDataSaida = String(raw.data_saida ?? "").trim();
  const emProducao = !rawDataSaida;
  const dataSaida = rawDataSaida || null;
  const statusProducao = emProducao
    ? "Em produção / Sem saída da fábrica"
    : `Saiu da fábrica em ${dataSaida}`;

  // Regra romaneio_emitido: "S" + data/hora = enviado para a loja
  const rawRomaneioEmitido = String(raw.romaneio_emitido ?? "").trim().toUpperCase();
  const romaneioEmitido = rawRomaneioEmitido === "S";
  const dataRomaneio = String(raw.data_romaneio ?? "").trim() || null;
  const horaRomaneio = String(raw.hora_romaneio ?? "").trim() || null;

  let statusEnvio = "Romaneio pendente (não enviado para a loja)";
  if (romaneioEmitido) {
    const horaInfo = horaRomaneio ? ` às ${horaRomaneio}` : "";
    const dataInfo = dataRomaneio ? ` em ${dataRomaneio}` : "";
    statusEnvio = `Enviado para a loja via romaneio${dataInfo}${horaInfo}`.trim();
  }

  const dataEmissao = String(raw.data_emissao ?? "").trim() || null;
  const prazoEntrega = String(raw.prazo_entrega ?? "").trim() || null;
  const previsaoEntrega = prazoEntrega ? prazoEntrega : "Não informado";

  const notasFiscais = parseNotasFiscais(raw.notas_fiscais);
  const notasFiscaisFormatadas = notasFiscais.map((nf) => {
    const seriePart = nf.serie ? ` (Série ${nf.serie})` : "";
    const valorPart = nf.valor ? ` - ${formatBrlCurrency(nf.valor)}` : "";
    return `NF ${nf.numero}${seriePart}${valorPart}`;
  });

  const valorTotal = parseSafeNumber(raw.valor_total);
  const valorLiquido = parseSafeNumber(raw.valor_liquido);

  const paciente = String(raw.paciente ?? raw.nome_paciente ?? "").trim() || null;
  const lentes = String(raw.lentes ?? raw.descricao_lentes ?? "").trim() || null;
  const armacao = String(raw.armacao ?? "").trim() || null;
  const observacao = String(raw.observacao ?? "").trim() || null;

  return {
    id_pedido: idPedido,
    codigo_cliente: codigoCliente,
    nome_cliente: nomeCliente,
    situacao,
    situacao_descricao: situacaoDescricao,
    em_producao: emProducao,
    data_saida: dataSaida,
    status_producao: statusProducao,
    romaneio_emitido: romaneioEmitido,
    data_romaneio: dataRomaneio,
    hora_romaneio: horaRomaneio,
    status_envio: statusEnvio,
    data_emissao: dataEmissao,
    prazo_entrega: prazoEntrega,
    previsao_entrega: previsaoEntrega,
    notas_fiscais: notasFiscais,
    notas_fiscais_formatadas: notasFiscaisFormatadas,
    valor_total: valorTotal,
    valor_total_formatado: formatBrlCurrency(valorTotal),
    valor_liquido: valorLiquido,
    valor_liquido_formatado: formatBrlCurrency(valorLiquido),
    paciente,
    lentes,
    armacao,
    observacao,
    raw,
  };
}

/** Formata resumo em texto claro para respostas no chat e para a IA. */
export function formatUnilentesOrdersSummary(pedidos: UnilentesPedido[]): string {
  if (!pedidos.length) {
    return "Nenhum pedido de lentes/laboratório encontrado na Unilentes para os filtros informados.";
  }

  const lines: string[] = [];
  lines.push(`Encontrado(s) ${pedidos.length} pedido(s) na Unilentes:`);

  pedidos.forEach((p, idx) => {
    lines.push("");
    lines.push(`• **Pedido #${p.id_pedido || "S/N"}**${p.codigo_cliente ? ` (Loja: ${p.codigo_cliente})` : ""}`);
    lines.push(`  - Situação: ${p.situacao_descricao}`);
    lines.push(`  - Produção: ${p.status_producao}`);
    lines.push(`  - Romaneio / Envio: ${p.status_envio}`);
    lines.push(`  - Previsão de entrega: ${p.previsao_entrega}`);
    if (p.notas_fiscais_formatadas.length) {
      lines.push(`  - Nota(s) Fiscal(is): ${p.notas_fiscais_formatadas.join(", ")}`);
    }
    if (p.valor_total_formatado) {
      lines.push(`  - Valor total: ${p.valor_total_formatado}`);
    }
    if (p.paciente) {
      lines.push(`  - Paciente/Cliente: ${p.paciente}`);
    }
    if (p.lentes) {
      lines.push(`  - Lentes: ${p.lentes}`);
    }
    if (p.armacao) {
      lines.push(`  - Armação: ${p.armacao}`);
    }
  });

  return lines.join("\n");
}

type HttpFetchFn = typeof fetch;

/** Executa uma chamada POST pontual na API da Unilentes. */
export async function executeUnilentesRequest(
  payload: Record<string, unknown>,
  apiKey: string,
  fetchFn: HttpFetchFn = fetch
): Promise<RawUnilentesPedido[]> {
  let response: Response;

  try {
    response = await fetchFn(UNILENTES_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": apiKey,
      },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    throw new UnilentesApiError(
      503,
      `Falha na comunicação de rede com a API da Unilentes: ${error instanceof Error ? error.message : "Erro desconhecido"}`
    );
  }

  if (response.status === 400) {
    const errBody = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    const msg =
      typeof errBody?.mensagem === "string"
        ? errBody.mensagem
        : typeof errBody?.erro === "string"
        ? errBody.erro
        : "Parâmetros inválidos enviados à API da Unilentes.";
    throw new UnilentesApiError(400, `Erro 400 da Unilentes: ${msg}`, errBody);
  }

  if (response.status === 403) {
    throw new UnilentesApiError(
      403,
      "Acesso negado pela API da Unilentes: chave de API inválida, sem permissão ou expirada."
    );
  }

  if (response.status === 404) {
    throw new UnilentesApiError(
      404,
      "Pedido ou recurso não encontrado na API da Unilentes."
    );
  }

  if (response.status === 503) {
    throw new UnilentesApiError(
      503,
      "A API da Unilentes está temporariamente indisponível (503). Tente novamente em instantes."
    );
  }

  if (!response.ok) {
    const errBody = await response.text().catch(() => "");
    throw new UnilentesApiError(
      response.status,
      `Erro na API da Unilentes (HTTP ${response.status}): ${errBody.slice(0, 200) || response.statusText}`
    );
  }

  const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;

  if (!json || typeof json !== "object") {
    throw new UnilentesApiError(502, "Resposta inválida retornada pela API da Unilentes (não é JSON).");
  }

  // Verifica sucesso: 1 (sucesso === 0 indica falha)
  if (json.sucesso === 0 || json.sucesso === false) {
    const msg =
      typeof json.mensagem === "string"
        ? json.mensagem
        : typeof json.erro === "string"
        ? json.erro
        : "Consulta não retornou sucesso na API da Unilentes.";
    throw new UnilentesApiError(400, `Consulta Unilentes: ${msg}`, json);
  }

  // Extrai lista de pedidos
  const rawList = Array.isArray(json.dados)
    ? json.dados
    : Array.isArray(json.pedidos)
    ? json.pedidos
    : Array.isArray(json)
    ? json
    : [];

  return rawList as RawUnilentesPedido[];
}

export type ConsultarUnilentesOptions = {
  apiKey?: string;
  fetchFn?: HttpFetchFn;
};

/**
 * Consulta pedidos na API da Unilentes com suporte a:
 * - Validação estrita de filtros e datas;
 * - Particionamento automático de intervalos > 92 dias;
 * - Consolidação e deduplicação por id_pedido;
 * - Normalização rica de status e campos vazios.
 */
export async function consultarUnilentesPedidos(
  params: UnilentesQueryParams,
  options: ConsultarUnilentesOptions = {}
): Promise<UnilentesQueryResult> {
  const normalized = validateAndNormalizeParams(params);
  const apiKey = options.apiKey || getUnilentesApiKey();
  const fetchFn = options.fetchFn || fetch;

  const basePayload: Record<string, unknown> = {};
  if (normalized.codigoCliente) basePayload.codigo_cliente = normalized.codigoCliente;
  if (normalized.romaneio) basePayload.romaneio = normalized.romaneio;

  let rawOrders: RawUnilentesPedido[] = [];
  let windowsCount = 1;

  if (normalized.idPedido) {
    // Consulta direta por ID de pedido
    const payload = { ...basePayload, id_pedido: normalized.idPedido };
    rawOrders = await executeUnilentesRequest(payload, apiKey, fetchFn);
  } else if (normalized.datePair) {
    const { key, inicio, fim } = normalized.datePair;
    const windows = partitionDateRange(inicio, fim, MAX_WINDOW_DAYS);
    windowsCount = windows.length;

    for (const win of windows) {
      const payload: Record<string, unknown> = {
        ...basePayload,
        [`${key}_inicio`]: win.inicio,
        [`${key}_fim`]: win.fim,
      };
      const orders = await executeUnilentesRequest(payload, apiKey, fetchFn);
      rawOrders.push(...orders);
    }
  }

  // Deduplicação por id_pedido mantendo a primeira ocorrência
  const seenIds = new Set<string>();
  const deduplicatedRaw: RawUnilentesPedido[] = [];

  for (const item of rawOrders) {
    const id = item?.id_pedido !== undefined && item?.id_pedido !== null ? String(item.id_pedido).trim() : "";
    if (id) {
      if (seenIds.has(id)) continue;
      seenIds.add(id);
    }
    deduplicatedRaw.push(item);
  }

  // Normalização de todos os pedidos
  const pedidos = deduplicatedRaw.map(normalizeUnilentesPedido);

  // Ordenação: pedidos com prazo_entrega ou data_emissao mais recentes primeiro
  pedidos.sort((a, b) => {
    const dateA = a.prazo_entrega || a.data_emissao || "";
    const dateB = b.prazo_entrega || b.data_emissao || "";
    if (dateA && dateB && dateA !== dateB) return dateB.localeCompare(dateA);
    return b.id_pedido.localeCompare(a.id_pedido);
  });

  const resumoTexto = formatUnilentesOrdersSummary(pedidos);

  return {
    sucesso: true,
    total: pedidos.length,
    pedidos,
    resumo_texto: resumoTexto,
    janelas_consultadas: windowsCount,
  };
}
