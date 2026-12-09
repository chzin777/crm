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
  /** Previsão de chegada (YYYY-MM-DD) enquanto não chegou na loja. */
  due: string | null;
  /** Data do fato da etapa (saída/envio, chegada na loja ou entrega), YYYY-MM-DD. */
  at: string | null;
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
  const ymd = (value: string | null | undefined) => (value ? value.slice(0, 10) : null);
  if (item.deliveredAt) return { ...base, stage: "entregue", detail: `Entregue ao cliente em ${shortDate(item.deliveredAt)}`, due: null, at: ymd(item.deliveredAt), late: false };
  if (factory?.situacao.toUpperCase() === "C") return { ...base, stage: "cancelado", detail: "Pedido cancelado na Unilentes", due: null, at: null, late: false };
  if (item.finishedAt || /produzid/i.test(item.situation)) {
    return { ...base, stage: "na_loja", detail: `Chegou na loja${item.finishedAt ? ` em ${at(shortDate(item.finishedAt), hour(item.finishedAt))}` : ""}, aguardando retirada`, due: null, at: ymd(item.finishedAt), late: false };
  }
  const due = factory?.prazoEntrega ?? ymd(item.labDue);
  const late = !!due && due < today;
  if (factory && (factory.romaneioEmitido || factory.dataSaida)) {
    const sent = factory.romaneioEmitido && factory.dataRomaneio
      ? `Enviada para a loja em ${at(shortDate(factory.dataRomaneio), hour(factory.horaRomaneio))}`
      : `Saiu da fábrica em ${shortDate(factory.dataSaida)}`;
    return { ...base, stage: "a_caminho", detail: sent, due, at: ymd(factory.dataRomaneio ?? factory.dataSaida), late: false };
  }
  const prazo = due ? `previsão ${at(shortDate(due), hour(factory?.horaEntrega ?? item.labDue))}` : "sem previsão";
  const where = factory ? "Em produção na Unilentes" : "No laboratório";
  return { ...base, stage: "producao", detail: `${where}, ${late ? `atrasada (${prazo})` : prazo}`, due, at: null, late };
}

/** Agrupa as lentes por OS (pedido de venda) e resume a OS pela lente mais atrasada no andamento. */
export function groupCustomerLab(items: VmsetLabItem[], factories: Map<string, LabFactoryStatus>, today: string): CustomerLabOrder[] {
  const orders = new Map<string, CustomerLabOrder>();
  for (const item of items) {
    const lens = lensStatus(item, item.labOrder ? factories.get(item.labOrder) ?? null : null, today);
    // Mesmo número de OS pode existir em outra loja (rede própria x franquias): agrupa por loja + OS.
    const number = item.order || item.protocol;
    const key = `${item.store}|${number}`;
    const current = orders.get(key) ?? { order: number, issuedAt: item.issuedAt, store: item.store, stage: "entregue" as LensStage, summary: "", lenses: [] };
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

/** Pergunta do cliente sobre o andamento do óculos/lentes/OS (pronto, chegou, previsão, laboratório). */
export function asksLabStatus(text: string) {
  const t = text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const subject = /\b(laboratorio|ordem de servico|os \d+|minhas? lentes?|meus? oculos|o oculos|a lente|as lentes|minha armacao)\b/.test(t);
  const progress = /\b(pront[oa]s?|chegou|chegaram|chega|andamento|previsao|quando|status|saiu|demora\w*|atras\w*|retirar|buscar|pegar|entrega\w*|ficou)\b/.test(t);
  if (subject && progress) return true;
  return /\b(ja )?(ficou|esta|ta) pront[oa]s?\b|\bja (chegou|chegaram|ficou)\b|\bposso (ir )?(buscar|retirar|pegar)\b|\bprevisao de (entrega|chegada)\b|\bquando (fica|chega|vai ficar|posso buscar|posso retirar)\b/.test(t);
}

const DAY_NAMES = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/** Data relativa a hoje para a IA falar com naturalidade ("hoje", "amanhã", "quinta (04/12)"). */
export function relativeDay(date: string | null, today: string) {
  if (!date) return null;
  const diff = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  if (diff === 0) return "hoje";
  if (diff === 1) return "amanhã";
  if (diff === -1) return "ontem";
  const label = `${DAY_NAMES[new Date(`${date}T12:00:00Z`).getUTCDay()]} (${shortDate(date)})`;
  return diff > 1 && diff < 7 ? label : shortDate(date);
}

/** Letra da lente no protocolo (79328A → "A"): cada lente/serviço da OS vira uma linha no laboratório. */
const lensLetter = (protocol: string) => /[A-Z]$/i.exec(protocol)?.[0].toUpperCase() ?? null;

/**
 * Fatos de laboratório para a IA: só dados (sem frase pronta), com o cenário classificado para ela adaptar a fala.
 * As OS ativas vêm primeiro; das entregues, só a mais recente (para "já não peguei?").
 */
export function labFactsForAi(orders: CustomerLabOrder[], today: string) {
  const active = orders.filter((order) => order.stage !== "entregue" && order.stage !== "cancelado");
  const lastDelivered = orders.find((order) => order.stage === "entregue");
  const scenario = (order: CustomerLabOrder) => {
    const ready = order.lenses.filter((lens) => lens.stage === "na_loja").length;
    const total = order.lenses.filter((lens) => lens.stage !== "cancelado").length;
    if (order.stage === "na_loja") return "tudo_pronto_aguardando_retirada";
    if (ready > 0) return "parcial_ainda_nao_pode_retirar";
    if (order.stage === "a_caminho") return "a_caminho_da_loja";
    return order.lenses.some((lens) => lens.late) ? "em_producao_atrasado" : total ? "em_producao" : "sem_dados";
  };
  return {
    hoje: today,
    os_em_andamento: active.map((order) => ({
      os: order.order,
      loja: order.store || null,
      data_da_venda: order.issuedAt ? order.issuedAt.slice(0, 10) : null,
      cenario: scenario(order),
      lentes: order.lenses.filter((lens) => lens.stage !== "cancelado").map((lens) => ({
        lente: lensLetter(lens.protocol),
        etapa: LENS_STAGE_LABEL[lens.stage],
        desde: relativeDay(lens.at, today),
        previsao_chegada: lens.stage === "producao" || lens.stage === "a_caminho" ? relativeDay(lens.due, today) : null,
        atrasada: lens.late,
        status_so_pelo_sistema_da_loja: !lens.factory,
      })),
    })),
    ultima_os_entregue: lastDelivered ? { os: lastDelivered.order, entregue: relativeDay(lastDelivered.lenses.find((lens) => lens.at)?.at ?? null, today) } : null,
  };
}

/** "LJ 35 BETULIA MOTTA GOMES DE OLIVEIRA LTDA" → "loja LJ 35" (sem razão social para o cliente). */
const storeForCustomer = (store: string | null) => {
  const code = store?.match(/^\s*LJ\s*\d+/i)?.[0].replace(/\s+/g, " ").trim().toUpperCase();
  return code ? ` na loja ${code}` : "";
};

/**
 * Resposta pronta com o status real da OS, para quando a IA (OpenAI) não responde: o cliente recebe o andamento
 * em vez de cair na fila. null = nenhuma OS em andamento (a equipe confirma).
 */
export function labStatusReply(facts: Pick<ReturnType<typeof labFactsForAi>, "os_em_andamento">, name?: string | null): string | null {
  const orders = facts.os_em_andamento.slice(0, 3);
  if (!orders.length) return null;
  const lines = orders.map((order) => {
    const os = `OS ${order.os}`;
    const due = order.lentes.map((lens) => lens.previsao_chegada).find(Boolean);
    switch (order.cenario) {
      case "tudo_pronto_aguardando_retirada": return `Seu óculos da ${os} já está pronto para retirada${storeForCustomer(order.loja)}.`;
      case "parcial_ainda_nao_pode_retirar": return `Na ${os}, parte das lentes já chegou${storeForCustomer(order.loja)}; ${due ? `o restante tem previsão para ${due}` : "o restante ainda está a caminho"}, então ainda não dá para retirar.`;
      case "a_caminho_da_loja": return `Seu óculos da ${os} já saiu do laboratório e está a caminho da loja${due ? `, com previsão para ${due}` : ""}.`;
      case "em_producao_atrasado": return `Seu óculos da ${os} ainda está em produção e passou um pouco da previsão. Sinto muito pela espera, a equipe da loja vai acompanhar de perto.`;
      case "em_producao": return `Seu óculos da ${os} está em produção${due ? `, com previsão de chegada para ${due}` : ""}.`;
      default: return null;
    }
  }).filter((line): line is string => !!line);
  if (!lines.length) return null;
  const first = name?.trim().split(/\s+/)[0];
  return `${first ? `${first[0].toUpperCase()}${first.slice(1).toLowerCase()}, consultei aqui no sistema. ` : "Consultei aqui no sistema. "}${lines.join(" ")}`;
}
