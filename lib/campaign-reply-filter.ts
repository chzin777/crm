import { detectOptOutCommand, normalizeCommand } from "@/lib/marketing-opt-out";
import { insideWindow } from "@/lib/whatsapp-window";

/** Resposta de um contato à campanha (primeira mensagem depois do envio) com a última mensagem dele no WhatsApp. */
export type CampaignReply = { contactId: string; reply: string; lastInboundAt: string | null };

export type ReplyWindow = "all" | "inside" | "outside";
export type ReplyFilter = { group?: string | null; text?: string | null; excludeNegative?: boolean; window?: ReplyWindow };

/** Chave da resposta: sem acento, maiúsculas, sem pontuação/emoji ("Sim!!" e "sim" são a mesma resposta). */
export const replyKey = (text: string) => normalizeCommand(text);

const NEGATIVE = new Set(["NAO", "N", "NAO OBRIGADO", "NAO OBRIGADA", "SEM INTERESSE", "NAO TENHO INTERESSE", "NAO QUERO", "NAO PRECISO", "AGORA NAO", "NO MOMENTO NAO"]);

/** Recusa ou pedido de descadastro (SAIR, PARAR, CANCELAR RECEBIMENTO, "não tenho interesse"...). */
export function isNegativeReply(text: string) {
  if (detectOptOutCommand(text) === "opt_out") return true;
  const key = replyKey(text);
  return NEGATIVE.has(key) || /^NAO (QUERO|TENHO INTERESSE|PRECISO|OBRIGAD)/.test(key);
}

/** Respostas mais frequentes (botões/quick-replies e textos curtos iguais) com a contagem de contatos. */
export function groupReplies(items: CampaignReply[], limit = 12) {
  const groups = new Map<string, { key: string; count: number; labels: Map<string, number> }>();
  for (const item of items) {
    const key = replyKey(item.reply);
    // Mídia, mensagem sem texto e textos longos não viram atalho (cada um é diferente).
    if (!key || item.reply.startsWith("[") || key.length > 60) continue;
    const group = groups.get(key) ?? { key, count: 0, labels: new Map<string, number>() };
    group.count += 1;
    const label = item.reply.trim();
    group.labels.set(label, (group.labels.get(label) ?? 0) + 1);
    groups.set(key, group);
  }
  return [...groups.values()]
    .filter((group) => group.count >= 2)
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
    .slice(0, limit)
    .map((group) => ({ key: group.key, label: [...group.labels.entries()].sort((a, b) => b[1] - a[1])[0][0], count: group.count, negative: isNegativeReply(group.key) }));
}

/** Recorte pelo conteúdo da resposta e pela janela de 24h. */
export function filterReplies<T extends CampaignReply>(items: T[], filter: ReplyFilter, now = Date.now()) {
  const group = filter.group ? replyKey(filter.group) : "";
  const text = filter.text ? replyKey(filter.text) : "";
  return items.filter((item) => {
    const key = replyKey(item.reply);
    if (group && key !== group) return false;
    // "rayban" acha "Ray-Ban": compara também sem espaços.
    if (text && !key.includes(text) && !key.replace(/ /g, "").includes(text.replace(/ /g, ""))) return false;
    if (filter.excludeNegative && isNegativeReply(item.reply)) return false;
    if (filter.window === "inside" && !insideWindow(item.lastInboundAt, now)) return false;
    if (filter.window === "outside" && insideWindow(item.lastInboundAt, now)) return false;
    return true;
  });
}

export const hasReplyFilter = (filter: ReplyFilter) => Boolean(filter.group || filter.text?.trim() || filter.excludeNegative || (filter.window && filter.window !== "all"));
