import "server-only";
import { prisma } from "@/lib/prisma";
import { phoneVariants } from "@/lib/chat/phone";
import { consultarUnilentesPedidos } from "./unilentes-service";
import { groupCustomerLab, labFactsForAi, type CustomerLabOrder, type LabFactoryStatus, type VmsetLabItem } from "./customer-lab";

const API_URL = () => process.env.VMSET_STOCK_URL?.trim() || "http://host.docker.internal:9005";
const API_TOKEN = () => process.env.VMSET_STOCK_TOKEN?.trim() ?? "";
const TIMEOUT_MS = 8000;
/** Pedidos da Unilentes consultados por vez (só os ainda não entregues ao cliente). */
const MAX_FACTORY_LOOKUPS = 12;

export type CustomerLabResult =
  | { status: "ok"; orders: CustomerLabOrder[]; factoryAvailable: boolean }
  | { status: "no_cpf" }
  | { status: "unavailable" };

/** CPF do contato: o campo do cadastro ou o do vínculo com o ERP ("cpf:..."). */
export async function contactCpf(contactId: string) {
  const contact = await prisma.contact.findUnique({ where: { id: contactId }, select: { cpf: true, sourceKey: true } });
  const raw = contact?.cpf || (contact?.sourceKey.startsWith("cpf:") ? contact.sourceKey.slice(4) : "");
  const cpf = (raw ?? "").replace(/\D/g, "");
  return cpf.length === 11 ? cpf : null;
}

/** CPF pelo telefone da conversa: só quando o número leva a UM único CPF (cadastro do VMSet ou CPF no CRM). */
export async function phoneCpf(contactId: string) {
  const contact = await prisma.contact.findUnique({ where: { id: contactId }, select: { phone: true } });
  if (!contact?.phone) return null;
  const related = await prisma.contact.findMany({ where: { phone: { in: phoneVariants(contact.phone) } }, select: { cpf: true, sourceKey: true } });
  const cpfs = new Set(related.map((item) => (item.cpf || (item.sourceKey.startsWith("cpf:") ? item.sourceKey.slice(4) : "")).replace(/\D/g, "")).filter((cpf) => cpf.length === 11));
  return cpfs.size === 1 ? [...cpfs][0] : null;
}

async function fetchLabItems(path: string, cpf: string, months: number, label: string): Promise<VmsetLabItem[] | null> {
  try {
    const response = await fetch(`${API_URL()}${path}?cpf=${cpf}&months=${months}`, { headers: { "x-api-key": API_TOKEN() }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    if (!response.ok) return null;
    const data = (await response.json()) as { items?: VmsetLabItem[] };
    return Array.isArray(data.items) ? data.items : [];
  } catch {
    console.warn(`[lentes] consulta ao VMSet (${label}) falhou`);
    return null;
  }
}

/** OS da rede própria e das franquias (bancos separados, mesma estrutura). null só se a rede própria falhar. */
async function vmsetLabItems(cpf: string, months: number): Promise<VmsetLabItem[] | null> {
  const [own, franchise] = await Promise.all([
    fetchLabItems("/lab/customer", cpf, months, "rede própria"),
    fetchLabItems("/franchise/lab/customer", cpf, months, "franquias"),
  ]);
  if (!own && !franchise) return null;
  return [...(own ?? []), ...(franchise ?? []).map((item) => ({ ...item, id: `franquia:${item.id}` }))];
}

async function factoryStatus(labOrder: string): Promise<LabFactoryStatus | null> {
  const result = await consultarUnilentesPedidos({ id_pedido: labOrder });
  const pedido = result.pedidos.find((item) => item.id_pedido === labOrder) ?? result.pedidos[0];
  if (!pedido) return null;
  const horaEntrega = typeof pedido.raw.hora_entrega === "string" ? pedido.raw.hora_entrega : null;
  return {
    situacao: pedido.situacao,
    dataSaida: pedido.data_saida,
    romaneioEmitido: pedido.romaneio_emitido,
    dataRomaneio: pedido.data_romaneio,
    horaRomaneio: pedido.hora_romaneio,
    prazoEntrega: pedido.prazo_entrega,
    horaEntrega,
  };
}

/** Como a IA usa os fatos: comportamento, nunca frase pronta. */
const AI_GUIDANCE =
  "Responda como uma pessoa da loja que acabou de olhar o sistema: com suas palavras, curto, variando a forma de dizer e no tom da conversa. " +
  "Use o 'cenario' de cada OS: parcial = ainda não dá pra retirar, diga o que já chegou e a previsão do que falta; tudo pronto = pode retirar na loja; " +
  "a caminho = já saiu e chega em breve; em produção = dê a previsão; atrasado = reconheça o atraso com empatia, sem culpar ninguém, e diga que a equipe vai acompanhar. " +
  "Fale 'lente' ou 'uma das lentes' em vez de letras e códigos; cite a loja se ajudar. Nunca invente data, prazo ou status que não esteja nos dados; sem previsão, diga que vai confirmar com a loja.";

const NO_DATA = {
  no_cpf: "Não há CPF no cadastro deste cliente, então não dá para localizar a OS. Peça o CPF do titular da compra (ou o número da OS) com naturalidade, sem prometer status.",
  unavailable: "O sistema da loja não respondeu agora. Diga com transparência que não conseguiu ver o andamento neste momento e que a equipe confirma, sem inventar status.",
  empty: "Não há óculos em produção neste CPF nos últimos 6 meses. Diga isso com naturalidade e pergunte se a compra foi feita em nome de outra pessoa ou se ele tem o número da OS; não invente status.",
};

/**
 * Fatos de laboratório do cliente da conversa para a IA (ferramenta e contexto do turno). CPF: o informado na conversa,
 * o do cadastro ou o único CPF ligado ao telefone do WhatsApp.
 */
export async function customerLabForAi(contactId: string, informedCpf?: string | null) {
  const cpf = informedCpf || (await contactCpf(contactId)) || (await phoneCpf(contactId).catch(() => null));
  if (!cpf) return { sucesso: false, orientacao: NO_DATA.no_cpf };
  const result = await customerLab(cpf, 6);
  if (result.status !== "ok") return { sucesso: false, orientacao: NO_DATA.unavailable };
  const facts = labFactsForAi(result.orders, today());
  return {
    sucesso: true,
    ...facts,
    ...(result.factoryAvailable ? {} : { aviso: "O laboratório não respondeu: status de fábrica pode estar desatualizado." }),
    orientacao: facts.os_em_andamento.length ? AI_GUIDANCE : facts.ultima_os_entregue ? `${NO_DATA.empty} A última OS já foi entregue (${facts.ultima_os_entregue.entregue}).` : NO_DATA.empty,
  };
}

/** Bloco de contexto do turno quando o cliente pergunta do óculos: os dados vão antes do modelo, sem depender da ferramenta. */
export async function labTurnFact(contactId: string, informedCpf?: string | null) {
  const data = await customerLabForAi(contactId, informedCpf);
  const { orientacao, ...rest } = data;
  return { fact: `ANDAMENTO DO ÓCULOS (sistema da loja, consultado agora): ${JSON.stringify(rest)}\n${orientacao}`, data };
}

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

/** Retrato curto por CPF: a aba e a IA consultam juntas sem bater duas vezes no VMSet e na Unilentes. */
const CACHE_MS = 60_000;
const cache = new Map<string, { at: number; value: Promise<CustomerLabResult> }>();

/** Lentes do cliente (OS do VMSet + andamento na Unilentes), cache de 1 min. Só leitura nos dois sistemas. */
export function customerLab(cpf: string, months = 12): Promise<CustomerLabResult> {
  const key = `${cpf}:${months}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = loadCustomerLab(cpf, months);
  cache.set(key, { at: Date.now(), value });
  // Falha não fica guardada: a próxima consulta tenta de novo.
  void value.then((result) => { if (result.status !== "ok" || !result.factoryAvailable) cache.delete(key); });
  if (cache.size > 500) for (const [old, entry] of cache) if (Date.now() - entry.at >= CACHE_MS) cache.delete(old);
  return value;
}

/** Falha do VMSet vira "unavailable"; da Unilentes, status só pelo VMSet. */
async function loadCustomerLab(cpf: string, months: number): Promise<CustomerLabResult> {
  const items = await vmsetLabItems(cpf, months);
  if (!items) return { status: "unavailable" };
  const pending = [...new Set(items.filter((item) => item.labOrder && !item.deliveredAt).map((item) => item.labOrder as string))].slice(0, MAX_FACTORY_LOOKUPS);
  const factories = new Map<string, LabFactoryStatus>();
  let factoryAvailable = true;
  await Promise.all(pending.map(async (labOrder) => {
    try {
      const status = await factoryStatus(labOrder);
      if (status) factories.set(labOrder, status);
    } catch {
      factoryAvailable = false;
    }
  }));
  if (!factoryAvailable) console.warn("[lentes] consulta à Unilentes falhou");
  return { status: "ok", orders: groupCustomerLab(items, factories, today()), factoryAvailable };
}
