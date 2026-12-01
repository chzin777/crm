/**
 * Lentes do cliente: OS de laboratório do VMSet (por CPF) cruzadas com o pedido na Unilentes.
 * A ligação é exata: o VMSet guarda o número do pedido da Unilentes em PRODUCAO_LABORATORIO.PRLA_PEDIDO_LAB.
 * Este arquivo só tem a parte pura (sem rede), para testes e uso no cliente.
 */

/** Linha de laboratório devolvida pela API do VMSet (/lab/customer): uma por lente/serviço. */
export type VmsetLabItem = {
  id: string;
  protocol: string;
  labOrder: string | null;
  situation: string;
  sentToLab: string | null;
  labDue: string | null;
  finishedAt: string | null;
  deliveredAt: string | null;
  order: string;
  issuedAt: string | null;
  store: string;
};

/** O que importa do pedido na Unilentes para o status. */
export type LabFactoryStatus = {
  situacao: string;
  dataSaida: string | null;
  romaneioEmitido: boolean;
  dataRomaneio: string | null;
  horaRomaneio: string | null;
  prazoEntrega: string | null;
  horaEntrega: string | null;
};

/** Etapas em ordem de andamento. */
export type LensStage = "producao" | "a_caminho" | "na_loja" | "entregue" | "cancelado";

export const LENS_STAGE_LABEL: Record<LensStage, string> = {
  producao: "Em produção",
  a_caminho: "A caminho da loja",
  na_loja: "Pronta na loja",
  entregue: "Entregue",
  cancelado: "Cancelado",
};

export type CustomerLens = {
  protocol: string;
  labOrder: string | null;
  stage: LensStage;
  detail: string;
  /** False quando a Unilentes não respondeu ou o pedido não é dela: status só pelo VMSet. */
  factory: boolean;
  late: boolean;
};

export type CustomerLabOrder = {
  order: string;
  issuedAt: string | null;
  store: string;
  stage: LensStage;
  summary: string;
  lenses: CustomerLens[];
};

const STAGE_ORDER: LensStage[] = ["producao", "a_caminho", "na_loja", "entregue"];

/** "2026-11-27T10:00:00" ou "2026-11-27" → "27/11". */
export function shortDate(value: string | null | undefined) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  return match ? `${match[3]}/${match[2]}` : "";
}

const hour = (value: string | null | undefined) => {
  const match = /T(\d{2}:\d{2})/.exec(value ?? "") ?? /^(\d{2}:\d{2})/.exec(value ?? "");
  return match && match[1] !== "00:00" ? match[1] : "";
};

const at = (date: string, time: string) => (time ? `${date} às ${time}` : date);

/** Etapa de uma lente: VMSet manda na entrega ao cliente e no recebimento na loja; a Unilentes, na fábrica e no envio. */
export function lensStatus(item: VmsetLabItem, factory: LabFactoryStatus | null, today: string): CustomerLens {
  const base = { protocol: item.protocol, labOrder: item.labOrder, factory: !!factory };
  if (item.deliveredAt) return { ...base, stage: "entregue", detail: `Entregue ao cliente em ${shortDate(item.deliveredAt)}`, late: false };
  if (factory?.situacao.toUpperCase() === "C") return { ...base, stage: "cancelado", detail: "Pedido cancelado na Unilentes", late: false };
  if (item.finishedAt || /produzid/i.test(item.situation)) {
    return { ...base, stage: "na_loja", detail: `Chegou na loja${item.finishedAt ? ` em ${at(shortDate(item.finishedAt), hour(item.finishedAt))}` : ""}, aguardando retirada`, late: false };
  }
  const due = factory?.prazoEntrega ?? item.labDue?.slice(0, 10) ?? null;
  const late = !!due && due < today;
  if (factory && (factory.romaneioEmitido || factory.dataSaida)) {
    const sent = factory.romaneioEmitido && factory.dataRomaneio
      ? `Enviada para a loja em ${at(shortDate(factory.dataRomaneio), hour(factory.horaRomaneio))}`
      : `Saiu da fábrica em ${shortDate(factory.dataSaida)}`;
    return { ...base, stage: "a_caminho", detail: sent, late: false };
  }
  const prazo = due ? `previsão ${at(shortDate(due), hour(factory?.horaEntrega ?? item.labDue))}` : "sem previsão";
  const where = factory ? "Em produção na Unilentes" : "No laboratório";
  return { ...base, stage: "producao", detail: `${where}, ${late ? `atrasada (${prazo})` : prazo}`, late };
}

/** Agrupa as lentes por OS (pedido de venda) e resume a OS pela lente mais atrasada no andamento. */
export function groupCustomerLab(items: VmsetLabItem[], factories: Map<string, LabFactoryStatus>, today: string): CustomerLabOrder[] {
  const orders = new Map<string, CustomerLabOrder>();
  for (const item of items) {
    const lens = lensStatus(item, item.labOrder ? factories.get(item.labOrder) ?? null : null, today);
    const key = item.order || item.protocol;
    const current = orders.get(key) ?? { order: key, issuedAt: item.issuedAt, store: item.store, stage: "entregue" as LensStage, summary: "", lenses: [] };
    current.lenses.push(lens);
    orders.set(key, current);
  }
  for (const order of orders.values()) {
    const active = order.lenses.filter((lens) => lens.stage !== "cancelado");
    if (!active.length) {
      order.stage = "cancelado";
      order.summary = "Pedido cancelado";
      continue;
    }
    order.stage = active.reduce<LensStage>((worst, lens) => (STAGE_ORDER.indexOf(lens.stage) < STAGE_ORDER.indexOf(worst) ? lens.stage : worst), "entregue");
    const ready = active.filter((lens) => lens.stage === "na_loja" || lens.stage === "entregue").length;
    order.summary =
      order.stage === "entregue" ? "Óculos entregue ao cliente"
      : order.stage === "na_loja" ? "Tudo pronto na loja, pode retirar"
      : ready ? `${ready} de ${active.length} prontas na loja, falta o restante`
      : order.stage === "a_caminho" ? "Lentes a caminho da loja"
      : active.some((lens) => lens.late) ? "Em produção, com atraso"
      : "Em produção no laboratório";
  }
  return [...orders.values()].sort((a, b) => (b.issuedAt ?? "").localeCompare(a.issuedAt ?? ""));
}
