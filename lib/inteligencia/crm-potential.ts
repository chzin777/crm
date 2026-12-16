/**
 * Potencial do CRM (puro, sem banco): quanto do faturamento vem de campanhas e de conversas no WhatsApp, e a projeção.
 * Mesmas regras do /vendas/ao-vivo: campanha = último envio entregue que aceita o pedido pela janela de atribuição;
 * conversa = cliente que escreveu nos 30 dias até a compra.
 */
import { isAttributedSale } from "@/lib/campaign-attribution";
import { addDays, brDay } from "@/lib/br-time";

export const WINDOW_DAYS = 30;
export const TREND_WEEKS = 12;
export const CONVERSATION_DAYS = 30;
/** Compras mínimas depois do envio para estimar quanto é venda a mais. */
const MIN_UPLIFT_BUYERS = 30;

type Identity = { phone: string | null; cpf: string | null };
export type PotentialOrder = Identity & { day: string; amount: number; firstSeen: Date | null; recurring: boolean };
export type PotentialTouch = Identity & { campaignId: string; sentAt: Date };
export type PotentialInbound = Identity & { days: string[] };
export type Origin = { campaignId: string | null; conversation: boolean };

export type Share = { revenue: number; orders: number; campaign: number; conversation: number; recurring: number };
export type CampaignRow = { name: string; delivered: number; orders: number; revenue: number };

export type CrmPotential = {
  from: string;
  to: string;
  updatedAt: string;
  /** Primeiro dia com mensagem de cliente registrada; antes dele não há conversa para cruzar. */
  historySince: string | null;
  current: Share;
  previous: Share;
  weeks: { from: string; to: string; campaign: number; conversation: number }[];
  messages: { attempted: number; delivered: number; read: number; replied: number; failed: number };
  reachable: number;
  reached: number;
  /** Custo por mensagem de marketing entregue (R$). */
  messageCost: number;
  /** Parte das compras pós-envio que não aconteceria no ritmo normal do mesmo público (0–1). */
  uplift: { low: number; high: number } | null;
  campaigns: CampaignRow[];
};

/** DDD + 8 últimos dígitos: ignora o 55 e o nono dígito. */
export function phoneKey(digits: string | null | undefined) {
  const raw = (digits ?? "").replace(/\D/g, "");
  const local = raw.length >= 12 && raw.startsWith("55") ? raw.slice(2) : raw;
  return local.length >= 10 ? local.slice(0, 2) + local.slice(-8) : null;
}

function indexBy<T extends Identity>(rows: T[]) {
  const index = new Map<string, T[]>();
  for (const row of rows) {
    for (const key of [row.phone && `p${row.phone}`, row.cpf && `c${row.cpf}`]) {
      if (!key) continue;
      const list = index.get(key);
      if (list) list.push(row);
      else index.set(key, [row]);
    }
  }
  return (who: Identity) => [...(who.phone ? index.get(`p${who.phone}`) ?? [] : []), ...(who.cpf ? index.get(`c${who.cpf}`) ?? [] : [])];
}

export function classifyOrders(orders: PotentialOrder[], touches: PotentialTouch[], inbound: PotentialInbound[], windowOf: (campaignId: string) => number): Origin[] {
  const touchesOf = indexBy(touches);
  const inboundOf = indexBy(inbound);
  return orders.map((order) => {
    let winner: PotentialTouch | null = null;
    for (const touch of touchesOf(order)) {
      if (winner && touch.sentAt <= winner.sentAt) continue;
      if (isAttributedSale({ saleDay: order.day, firstSeen: order.firstSeen, sentDay: brDay(touch.sentAt), sentAt: touch.sentAt, windowDays: windowOf(touch.campaignId) })) winner = touch;
    }
    const since = addDays(order.day, -CONVERSATION_DAYS);
    const conversation = inboundOf(order).some((row) => row.days.some((day) => day >= since && day <= order.day));
    return { campaignId: winner?.campaignId ?? null, conversation };
  });
}

/** Soma de um intervalo; cada pedido entra uma vez só: campanha primeiro, conversa para o resto. */
export function shareOf(orders: PotentialOrder[], origins: Origin[], from: string, to: string): Share {
  const share: Share = { revenue: 0, orders: 0, campaign: 0, conversation: 0, recurring: 0 };
  orders.forEach((order, i) => {
    if (order.day < from || order.day > to) return;
    share.revenue += order.amount;
    share.orders += 1;
    if (order.recurring) share.recurring += order.amount;
    if (origins[i].campaignId) share.campaign += order.amount;
    else if (origins[i].conversation) share.conversation += order.amount;
  });
  return share;
}

export function upliftOf(buyers: { after: number; justBefore: number; monthBefore: number }) {
  if (buyers.after < MIN_UPLIFT_BUYERS) return null;
  const extra = (before: number) => Math.max(0, 1 - before / buyers.after);
  const [low, high] = [extra(buyers.justBefore), extra(buyers.monthBefore)].sort((a, b) => a - b);
  return { low, high };
}

/* ---------- Projeção ---------- */

export type ScenarioInput = {
  /** Mensagens entregues por mês. */
  messages: number;
  /** Vendido por mensagem entregue (R$). */
  perMessage: number;
  /** Quantas vezes as vendas vindas de conversa crescem. */
  conversationFactor: number;
};
export type ScenarioName = "realista" | "otimista";

/**
 * Premissas: o realista fala com 30% da base alcançável por mês e o otimista com 45%. O retorno por mensagem cai um
 * pouco, porque ampliar o público alcança gente menos propensa a comprar.
 */
const PRESETS: Record<ScenarioName, { reach: number; yield: number; conversation: number }> = {
  realista: { reach: 0.3, yield: 0.85, conversation: 3 },
  otimista: { reach: 0.45, yield: 0.95, conversation: 4 },
};

export const perMessageOf = (data: CrmPotential) => (data.messages.delivered > 0 ? data.current.campaign / data.messages.delivered : 0);

export function scenarioPreset(name: ScenarioName, data: CrmPotential): ScenarioInput {
  const preset = PRESETS[name];
  return {
    messages: Math.max(data.messages.delivered, Math.round((data.reachable * preset.reach) / 1000) * 1000),
    perMessage: Math.round(perMessageOf(data) * preset.yield * 10) / 10,
    conversationFactor: preset.conversation,
  };
}

/** Percentuais sobre o faturamento atual dos 30 dias; campanha nunca passa do que os clientes recorrentes compram. */
export function projectScenario(input: ScenarioInput, data: CrmPotential) {
  const total = data.current.revenue;
  if (total <= 0) return { campaignRevenue: 0, campaignShare: 0, whatsappShare: 0, whatsappRevenue: 0, cost: 0 };
  const campaignRevenue = Math.min(input.messages * input.perMessage, data.current.recurring);
  const whatsappRevenue = Math.min(total, campaignRevenue + data.current.conversation * input.conversationFactor);
  return { campaignRevenue, campaignShare: campaignRevenue / total, whatsappRevenue, whatsappShare: whatsappRevenue / total, cost: input.messages * data.messageCost };
}
