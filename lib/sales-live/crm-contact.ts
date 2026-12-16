/**
 * Venda de cliente atendido pelo WhatsApp (puro): vale a conversa dos 30 dias até o dia da venda, e não até hoje;
 * senão uma compra de janeiro viraria "WhatsApp" porque o cliente escreveu agora.
 */
import { addDays } from "@/lib/br-time";

export const CRM_WINDOW_DAYS = 30;
/** Contato do CRM: telefone DDD+8 dígitos, CPF, conversa mais recente e dias (Brasília) em que escreveu. */
export type CrmContact = { pkey: string | null; cpf: string | null; conv: string | null; days: string[] };

/** Pedido → conversa do cliente (null = atendido, sem conversa localizada); pedido sem atendimento fica fora. */
export function crmContactOrders(orders: { key: string; saleDay: string; phones: string[]; cpfs: string[] }[], contacts: CrmContact[]) {
  const index = new Map<string, CrmContact[]>();
  const add = (key: string, contact: CrmContact) => index.set(key, [...(index.get(key) ?? []), contact]);
  for (const contact of contacts) {
    if (contact.pkey) add(`p${contact.pkey}`, contact);
    if (contact.cpf) add(`c${contact.cpf}`, contact);
  }
  const result = new Map<string, string | null>();
  for (const order of orders) {
    const since = addDays(order.saleDay, -CRM_WINDOW_DAYS);
    const found = [...order.phones.map((phone) => `p${phone}`), ...order.cpfs.map((cpf) => `c${cpf}`)]
      .flatMap((key) => index.get(key) ?? [])
      .filter((contact) => contact.days.some((day) => day >= since && day <= order.saleDay));
    if (found.length) result.set(order.key, found.find((contact) => contact.conv)?.conv ?? null);
  }
  return result;
}
