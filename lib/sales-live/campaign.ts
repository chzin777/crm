/**
 * Campanha da venda no feed de /vendas/ao-vivo (puro, sem banco): mesma regra do relatório de /campanhas.
 * Vale o último envio entregue ao cliente (last-touch) que aceitaria o pedido pela janela de atribuição da campanha.
 */
import { brDay, isAttributedSale } from "@/lib/campaign-attribution";

/** Envio entregue ao cliente (telefone DDD+8 dígitos e/ou CPF do cadastro que recebeu). */
export type CampaignTouch = { campaignId: string; sentAt: Date; phone: string | null; cpf: string | null };

/** Envios de follow-up ("followup:<id>") contam como a própria campanha. */
export const baseCampaignId = (id: string) => (id.startsWith("followup:") ? id.slice("followup:".length) : id);

/**
 * Nome da campanha do pedido, ou null. `saleDay`: dia do pedido; `placedAt`: instante do pedido quando é do próprio dia
 * (pedido feito antes da mensagem, no mesmo dia, não conta). Campanha sem nome (excluída ou envio em massa) não vira selo.
 */
export function orderCampaign(
  order: { saleDay: string; placedAt: Date | null; phones: string[]; cpfs: string[] },
  touches: CampaignTouch[],
  input: { windowOf: (campaignId: string) => number; nameOf: (campaignId: string) => string | null | undefined },
): string | null {
  const phones = new Set(order.phones);
  const cpfs = new Set(order.cpfs);
  let winner: { campaignId: string; sentAt: Date } | null = null;
  for (const touch of touches) {
    if (!((touch.phone && phones.has(touch.phone)) || (touch.cpf && cpfs.has(touch.cpf)))) continue;
    const campaignId = baseCampaignId(touch.campaignId);
    const attributed = isAttributedSale({ saleDay: order.saleDay, firstSeen: order.placedAt, sentDay: brDay(touch.sentAt), sentAt: touch.sentAt, windowDays: input.windowOf(campaignId) });
    if (!attributed) continue;
    if (!winner || touch.sentAt > winner.sentAt || (touch.sentAt.getTime() === winner.sentAt.getTime() && campaignId < winner.campaignId)) winner = { campaignId, sentAt: touch.sentAt };
  }
  return winner ? input.nameOf(winner.campaignId)?.trim() || null : null;
}
