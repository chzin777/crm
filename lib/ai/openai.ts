import "server-only";
import { readAiSettings, recordAiUsage } from "@/lib/ai/store";
import { FLAGSHIP_MODEL, flagshipModel, type AiSettings } from "@/lib/ai/settings";
import { estimateTokens, TRANSCRIPTION_MODEL, transcriptionCostUsd } from "@/lib/ai/attachments";
import { audioFileName, type AiContentPart } from "@/lib/ai/multimodal";

/** Cliente mínimo da OpenAI (Chat Completions via fetch): a chave fica só no servidor (.env). */
const API_URL = "https://api.openai.com/v1/chat/completions";
const TRANSCRIPTION_URL = "https://api.openai.com/v1/audio/transcriptions";
const TIMEOUT_MS = 45_000;

export class AiError extends Error {
  constructor(message: string, readonly status = 502, readonly creditExhausted = false) {
    super(message);
  }
}

export const aiConfigured = () => !!process.env.OPENAI_API_KEY?.trim();

/** content em partes leva imagem (image_url) e PDF (file) junto do texto. */
export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type ChatMessage =
  | { role: "system" | "user"; content: string | AiContentPart[] }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };
/** Ferramenta somente leitura que o modelo pode chamar (definição no formato da OpenAI + execução no servidor). */
export type AiTool = { definition: { type: "function"; function: { name: string; description: string; parameters: object } }; run: (args: Record<string, unknown>) => Promise<unknown> };
export type AiCallMeta = {
  feature: string; conversationId?: string | null; userId?: string | null; maxTokens?: number; settings?: AiSettings; tools?: AiTool[];
  /** Temperatura desta chamada (sem ela, a de /ia). null = padrão do modelo. */
  temperature?: number | null;
  /** Structured Outputs: a resposta segue exatamente este JSON Schema (strict). Sem ele, json_object livre. */
  jsonSchema?: { name: string; schema: object };
  /** Modelo próprio para tarefas simples e frequentes (ex.: triagem); sem ele, o modelo configurado em /ia. */
  model?: string;
  /** Permite uma variante econômica escolhida explicitamente para uma tarefa de background. */
  allowMiniModel?: boolean;
  /** Resposta livre (sem response_format json): o texto vira { reply } quando não for JSON. */
  plainText?: boolean;
  /** Recebe os nomes das ferramentas chamadas (inspeção e teste de /ia). */
  trace?: AiCallTrace;
};
export type AiCallTrace = { toolCalls: string[] };
/** Espera antes de cada nova tentativa quando a OpenAI oscila (5xx, 429, rede). */
export const OPENAI_RETRY_DELAYS_MS = [1_000, 3_000];
export const retryableStatus = (status: number) => status >= 500 || status === 429;
/** Rodadas de ferramenta por resposta (evita laço e custo descontrolado). */
const MAX_TOOL_ROUNDS = 2;

const NO_TEMPERATURE_MODELS = new Set<string>();
const NO_REASONING_MODELS = new Set<string>();
/** Tokens extras de raciocínio (contam dentro de max_completion_tokens nos modelos com reasoning). */
const REASONING_BUDGET = 2000;

/**
 * Raciocínio dos modelos GPT-5.1+ (inclui o principal gpt-5.4): "low" = rápido para WhatsApp, mas pensando no
 * contexto antes de responder. Com ferramentas o /v1/chat/completions do gpt-5.4 só aceita "none" (recusa function
 * tools com raciocínio): vai "none", que aceita temperatura. Outros modelos: sem o parâmetro.
 */
export function reasoningEffortFor(model: string, hasTools = false): "low" | "none" | null {
  if (!/^gpt-5\.[1-9]/i.test(model) || /-pro\b/i.test(model)) return null;
  return hasTools ? "none" : "low";
}

/** Erros da OpenAI traduzidos para a equipe: nunca expõe a chave nem o corpo bruto. */
function friendlyError(status: number, code: string | undefined, type: string | undefined) {
  if (code === "credit_balance_exhausted" || type === "insufficient_quota") return new AiError("A conta da OpenAI está sem créditos. Adicione créditos em platform.openai.com para usar a IA.", 402, true);
  if (status === 401) return new AiError("A chave da OpenAI é inválida ou foi revogada.", 502);
  if (status === 404) return new AiError("O modelo de IA configurado não existe nesta conta. Revise o modelo na página Inteligência Artificial.", 502);
  if (status === 429) return new AiError("Limite de uso da OpenAI atingido. Tente de novo em instantes.", 429);
  if (status >= 500) return new AiError("A OpenAI está instável no momento. Tente de novo em instantes.", 503);
  return new AiError("Não foi possível gerar a resposta da IA.", 502);
}

/** Pede uma resposta em JSON, registra tokens e custo, e devolve o objeto já lido. */
export async function aiJson<T>(messages: ChatMessage[], meta: AiCallMeta): Promise<T> {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) throw new AiError("IA não configurada: defina OPENAI_API_KEY no servidor.", 503);
  // O teste da página /ia usa os parâmetros ainda não salvos.
  const settings = meta.settings ?? (await readAiSettings());
  // Sempre o modelo principal: variante mini/nano (no banco, na tela ou no OPENAI_MODEL do servidor) é promovida.
  const selectedModel = meta.model || settings.model || process.env.OPENAI_MODEL?.trim() || FLAGSHIP_MODEL;
  const model = meta.allowMiniModel && meta.model?.trim() ? meta.model.trim() : flagshipModel(selectedModel);
  const base = { feature: meta.feature, model, conversationId: meta.conversationId, userId: meta.userId };

  type Body = {
    error?: { code?: string; type?: string; param?: string };
    choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
  };
  const history: ChatMessage[] = [...messages];
  const tools = meta.tools ?? [];
  let reasoning = NO_REASONING_MODELS.has(model) ? null : reasoningEffortFor(model, tools.length > 0);
  const call = async (temperature: number | null, withTools: boolean) => {
    const response = await fetch(API_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model, messages: history,
        ...(meta.plainText ? {} : { response_format: meta.jsonSchema ? { type: "json_schema", json_schema: { name: meta.jsonSchema.name, strict: true, schema: meta.jsonSchema.schema } } : { type: "json_object" } }),
        max_completion_tokens: (meta.maxTokens ?? 1200) + (reasoning === "low" ? REASONING_BUDGET : 0),
        ...(reasoning ? { reasoning_effort: reasoning } : {}),
        // Com raciocínio ligado ("low") os modelos GPT-5.x só aceitam a temperatura padrão; "none" aceita.
        ...(reasoning === "low" || temperature === null ? {} : { temperature }),
        // Na última rodada as ferramentas seguem declaradas (o histórico tem chamadas), mas o modelo precisa responder.
        ...(tools.length ? { tools: tools.map((tool) => tool.definition), tool_choice: withTools ? "auto" : "none" } : {}),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { response, body: (await response.json().catch(() => ({}))) as Body };
  };

  // Oscilação da OpenAI (5xx, 429 sem ser falta de crédito, rede/timeout): tenta de novo com espera curta antes de
  // desistir; as ferramentas já executadas ficam no histórico e não rodam de novo.
  const callWithRetry = async (temperature: number | null, withTools: boolean) => {
    for (let attempt = 0; ; attempt += 1) {
      try {
        const result = await call(temperature, withTools);
        const quota = result.body.error?.code === "credit_balance_exhausted" || result.body.error?.type === "insufficient_quota";
        if (!retryableStatus(result.response.status) || quota || attempt >= OPENAI_RETRY_DELAYS_MS.length) return result;
        console.warn(`[ai] OpenAI ${result.response.status} (${meta.feature}): nova tentativa ${attempt + 1}`);
      } catch (error) {
        // Tempo esgotado (45 s) não repete: o cliente já esperou demais.
        if (attempt >= OPENAI_RETRY_DELAYS_MS.length || (error instanceof Error && error.name === "TimeoutError")) throw error;
        console.warn(`[ai] OpenAI sem resposta (${meta.feature}): nova tentativa ${attempt + 1}`);
      }
      await new Promise((resolve) => setTimeout(resolve, OPENAI_RETRY_DELAYS_MS[attempt]));
    }
  };

  // Modelo que já recusou temperatura neste processo vai direto sem ela (sem uma chamada perdida por resposta).
  let temperature = NO_TEMPERATURE_MODELS.has(model) ? null : meta.temperature !== undefined ? meta.temperature : settings.temperature;
  let body: Body = {};
  for (let round = 0; ; round += 1) {
    let response: Response;
    const withTools = round < MAX_TOOL_ROUNDS;
    try {
      ({ response, body } = await callWithRetry(temperature, withTools));
      // Modelo sem suporte a reasoning_effort: repete sem o parâmetro (e não tenta mais neste processo).
      if (response.status === 400 && reasoning && body.error?.param === "reasoning_effort") {
        reasoning = null;
        NO_REASONING_MODELS.add(model);
        ({ response, body } = await call(temperature, withTools));
      }
      // Modelo que só aceita a temperatura padrão: repete sem ela em vez de falhar.
      if (response.status === 400 && reasoning !== "low" && temperature !== null && body.error?.param === "temperature") {
        temperature = null;
        NO_TEMPERATURE_MODELS.add(model);
        ({ response, body } = await call(null, withTools));
      }
    } catch {
      await recordAiUsage({ ...base, inputTokens: 0, outputTokens: 0, ok: false, error: "Tempo esgotado" });
      throw new AiError("A IA demorou demais para responder. Tente de novo.", 504);
    }
    if (!response.ok) {
      const error = friendlyError(response.status, body.error?.code, body.error?.type);
      // Motivo original da OpenAI no log do servidor (a tela mostra a versão traduzida).
      console.error(`[ai] OpenAI ${response.status} (${meta.feature}): ${(body.error as { message?: string } | undefined)?.message ?? body.error?.code ?? "sem detalhe"}`);
      await recordAiUsage({ ...base, inputTokens: 0, outputTokens: 0, ok: false, error: error.message, creditExhausted: error.creditExhausted });
      throw error;
    }
    await recordAiUsage({ ...base, inputTokens: body.usage?.prompt_tokens ?? 0, outputTokens: body.usage?.completion_tokens ?? 0, cachedTokens: body.usage?.prompt_tokens_details?.cached_tokens ?? 0, ok: true });
    const calls = body.choices?.[0]?.message?.tool_calls ?? [];
    if (!calls.length || !withTools) break;
    // Ferramentas somente leitura: o resultado volta ao modelo como mensagem "tool" e ele escreve a resposta.
    history.push({ role: "assistant", content: body.choices?.[0]?.message?.content ?? null, tool_calls: calls });
    for (const toolCall of calls) {
      meta.trace?.toolCalls.push(toolCall.function.name);
      const tool = tools.find((item) => item.definition.function.name === toolCall.function.name);
      let output: unknown;
      try {
        output = tool ? await tool.run(JSON.parse(toolCall.function.arguments || "{}") as Record<string, unknown>) : { erro: "ferramenta desconhecida" };
      } catch (error) {
        console.error(`[ai] ferramenta ${toolCall.function.name}:`, error);
        output = { erro: "falha ao consultar" };
      }
      history.push({ role: "tool", tool_call_id: toolCall.id, content: JSON.stringify(output) });
    }
  }
  const content = body.choices?.[0]?.message?.content;
  if (!content) throw new AiError("A IA não devolveu conteúdo. Tente de novo.");
  try {
    return JSON.parse(content) as T;
  } catch {
    // Sem formato JSON pedido pelos módulos: o texto do modelo é a resposta ao cliente.
    if (meta.plainText) return { reply: content.trim() } as T;
    throw new AiError("A IA devolveu uma resposta fora do formato. Tente de novo.");
  }
}

/**
 * Transcreve o áudio do cliente (whisper-1, português). Registra no consumo pela duração do áudio;
 * os tokens gravados são a estimativa do texto transcrito.
 */
export async function transcribeAudio(audio: { name: string; mime: string; data: Uint8Array }, meta: Omit<AiCallMeta, "maxTokens">): Promise<string> {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) throw new AiError("IA não configurada: defina OPENAI_API_KEY no servidor.", 503);
  const base = { feature: "transcription", model: TRANSCRIPTION_MODEL, conversationId: meta.conversationId, userId: meta.userId };
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio.data)], { type: audio.mime.split(";")[0] || "audio/ogg" }), audioFileName(audio.mime, audio.name || "audio"));
  form.append("model", TRANSCRIPTION_MODEL);
  form.append("language", "pt");
  form.append("prompt", "Atendimento de ótica: Miu Miu, Ray-Ban, Prada, Prada Linea Rossa, Oakley, Vogue, Ana Hickmann, Dolce & Gabbana, Versace, Gucci, Tiffany, Carolina Herrera.");
  form.append("response_format", "verbose_json");

  type Body = { error?: { code?: string; type?: string; message?: string }; text?: string; duration?: number };
  let response: Response;
  let body: Body;
  try {
    response = await fetch(TRANSCRIPTION_URL, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(TIMEOUT_MS) });
    body = (await response.json().catch(() => ({}))) as Body;
  } catch {
    await recordAiUsage({ ...base, inputTokens: 0, outputTokens: 0, ok: false, error: "Tempo esgotado na transcrição" });
    throw new AiError("A transcrição do áudio demorou demais. Tente de novo.", 504);
  }
  if (!response.ok) {
    const error = response.status === 400 ? new AiError("Não foi possível ler este áudio. Tente outro formato (OGG, MP3, M4A, WAV ou WEBM).", 422) : friendlyError(response.status, body.error?.code, body.error?.type);
    console.error(`[ai] OpenAI ${response.status} (transcrição): ${body.error?.message ?? body.error?.code ?? "sem detalhe"}`);
    await recordAiUsage({ ...base, inputTokens: 0, outputTokens: 0, ok: false, error: error.message, creditExhausted: error.creditExhausted });
    throw error;
  }
  const text = body.text?.trim() ?? "";
  await recordAiUsage({ ...base, inputTokens: 0, outputTokens: estimateTokens(text), ok: true, costUsd: transcriptionCostUsd(Number(body.duration)) });
  return text;
}

const EMBEDDINGS_URL = "https://api.openai.com/v1/embeddings";
export const EMBEDDING_MODEL = "text-embedding-3-small";
/** US$ 0,02 por 1 milhão de tokens (text-embedding-3-small). */
const EMBEDDING_PRICE_PER_MILLION_USD = 0.02;

/** Embeddings da base de conhecimento (RAG), em lotes de até 64 textos. Registra tokens e custo no consumo. */
export async function embedTexts(texts: string[], meta: Pick<AiCallMeta, "feature" | "userId" | "conversationId">): Promise<number[][]> {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) throw new AiError("IA não configurada: defina OPENAI_API_KEY no servidor.", 503);
  const base = { feature: meta.feature, model: EMBEDDING_MODEL, conversationId: meta.conversationId, userId: meta.userId };
  const vectors: number[][] = [];
  for (let start = 0; start < texts.length; start += 64) {
    const batch = texts.slice(start, start + 64).map((text) => text.slice(0, 8000));
    type Body = { error?: { code?: string; type?: string; message?: string }; data?: { index: number; embedding: number[] }[]; usage?: { prompt_tokens?: number } };
    let response: Response;
    let body: Body;
    try {
      response = await fetch(EMBEDDINGS_URL, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: EMBEDDING_MODEL, input: batch }), signal: AbortSignal.timeout(TIMEOUT_MS) });
      body = (await response.json().catch(() => ({}))) as Body;
    } catch {
      await recordAiUsage({ ...base, inputTokens: 0, outputTokens: 0, ok: false, error: "Tempo esgotado nos embeddings" });
      throw new AiError("A indexação demorou demais. Tente de novo.", 504);
    }
    if (!response.ok || !body.data) {
      const error = friendlyError(response.status, body.error?.code, body.error?.type);
      console.error(`[ai] OpenAI ${response.status} (embeddings): ${body.error?.message ?? body.error?.code ?? "sem detalhe"}`);
      await recordAiUsage({ ...base, inputTokens: 0, outputTokens: 0, ok: false, error: error.message, creditExhausted: error.creditExhausted });
      throw error;
    }
    const tokens = body.usage?.prompt_tokens ?? 0;
    await recordAiUsage({ ...base, inputTokens: tokens, outputTokens: 0, ok: true, costUsd: (tokens / 1_000_000) * EMBEDDING_PRICE_PER_MILLION_USD });
    vectors.push(...[...body.data].sort((a, b) => a.index - b.index).map((item) => item.embedding));
  }
  return vectors;
}
