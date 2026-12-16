/**
 * Recuperação de avaliações negativas (regras puras: API e tela de /nps). Testado em tests/nps-recovery.test.ts.
 * A avaliação fica pendente até alguém da equipe escrever ao cliente depois da nota; mensagem da IA não conta.
 */
import { npsBand } from "@/lib/nps-scale";

export type NpsContact = { at: string; by: string | null };
type Rated = { score: number; answeredAt: string | Date; contactedAt: string | null };

/** Primeira mensagem da equipe depois da nota, por avaliação. `messages` em ordem de data. */
export function firstContactAfter(answer: { contactId: string; answeredAt: Date }, messages: { contactId: string; createdAt: Date; authorName: string | null }[]): NpsContact | null {
  const found = messages.find((message) => message.contactId === answer.contactId && message.createdAt > answer.answeredAt);
  return found ? { at: found.createdAt.toISOString(), by: found.authorName } : null;
}

export const isNegative = (item: { score: number }) => npsBand(item.score) === "detractor";
export const needsContact = (item: Rated) => isNegative(item) && !item.contactedAt;

/** Negativas sem contato no topo; dentro de cada grupo, da mais recente para a mais antiga. */
export function sortForRecovery<T extends Rated>(items: T[]): T[] {
  return [...items].sort((a, b) => Number(needsContact(b)) - Number(needsContact(a)) || new Date(b.answeredAt).getTime() - new Date(a.answeredAt).getTime());
}

/** As mais recentes e todas as negativas do período (nenhuma some por ser mais antiga). */
export const latestWithNegatives = <T extends { score: number }>(items: T[], limit: number) => items.filter((item, index) => index < limit || isNegative(item));
