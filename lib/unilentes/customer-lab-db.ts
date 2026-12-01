import "server-only";
import { prisma } from "@/lib/prisma";
import { consultarUnilentesPedidos } from "./unilentes-service";
import { groupCustomerLab, type CustomerLabOrder, type LabFactoryStatus, type VmsetLabItem } from "./customer-lab";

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

async function vmsetLabItems(cpf: string, months: number): Promise<VmsetLabItem[] | null> {
  try {
    const response = await fetch(`${API_URL()}/lab/customer?cpf=${cpf}&months=${months}`, { headers: { "x-api-key": API_TOKEN() }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    if (!response.ok) return null;
    const data = (await response.json()) as { items?: VmsetLabItem[] };
    return Array.isArray(data.items) ? data.items : [];
  } catch {
    console.warn("[lentes] consulta ao VMSet falhou");
    return null;
  }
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

/** Ferramenta da IA sem número de pedido nem período: lentes do cliente desta conversa (CPF do cadastro). */
export async function customerLabForAi(contactId: string) {
  const cpf = await contactCpf(contactId);
  if (!cpf) return { sucesso: false, orientacao: "O cadastro deste cliente não tem CPF. Peça o CPF ou o número da OS para consultar as lentes." };
  const result = await customerLab(cpf, 6);
  if (result.status !== "ok") return { sucesso: false, orientacao: "O sistema da loja não respondeu agora. Diga que vai verificar e peça um instante, sem inventar status." };
  const open = result.orders.filter((order) => order.stage !== "entregue" && order.stage !== "cancelado");
  return {
    sucesso: true,
    os_em_andamento: open.map((order) => ({
      os: order.order, loja: order.store, situacao: order.summary,
      lentes: order.lenses.map((lens) => ({ etapa: lens.stage, detalhe: lens.detail })),
    })),
    ultima_entregue: result.orders.find((order) => order.stage === "entregue")?.lenses[0]?.detail ?? null,
    orientacao: open.length
      ? "Informe com suas palavras, curto, em que pé está cada OS (pronta na loja, a caminho, em produção com previsão). Não cite códigos internos nem o nome do laboratório."
      : "Não há óculos em produção para este cliente nos últimos 6 meses. Diga isso com gentileza e pergunte se a compra foi em outro CPF.",
  };
}

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

/** Lentes do cliente (OS do VMSet + andamento na Unilentes). Falha do VMSet vira "unavailable"; da Unilentes, status só pelo VMSet. */
export async function customerLab(cpf: string, months = 12): Promise<CustomerLabResult> {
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
