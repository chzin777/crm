/**
 * Mensagem logo depois do encerramento, da pesquisa de satisfação ou da exclusão da conversa: a IA lê e decide se é
 * só cortesia ("Disponham!", "Valeu, até a próxima", elogio, emoji) ou um pedido novo. Puro (sem banco nem rede).
 */
import { detectOptOutCommand } from "@/lib/marketing-opt-out";

/** Janela depois do último fim (encerramento, resposta da pesquisa ou exclusão) em que vale a leitura de cortesia. */
export const POST_END_WINDOW_MS = 2 * 60 * 60 * 1000;
/** Mensagem longa quase nunca é só cortesia: vai direto para o atendimento. */
const MAX_COURTESY_CHARS = 280;

export type EndEvent = { kind: "closed" | "survey" | "deleted"; at: Date };

/** O fim mais recente dentro da janela (ou null): é dele que a mensagem pode ser resposta. */
export function latestEnd(events: (EndEvent | null | undefined)[], receivedAt: Date): EndEvent | null {
  let best: EndEvent | null = null;
  for (const event of events) {
    if (!event) continue;
    const age = receivedAt.getTime() - event.at.getTime();
    if (age < 0 || age > POST_END_WINDOW_MS) continue;
    if (!best || event.at > best.at) best = event;
  }
  return best;
}

/** Vale perguntar à IA? Texto curto, sem descadastro (SAIR/PARAR/REATIVAR seguem o fluxo de LGPD). */
export function worthCourtesyCheck(text: string) {
  const value = text.trim();
  return !!value && value.length <= MAX_COURTESY_CHARS && !detectOptOutCommand(value);
}

export const POST_CLOSE_INTENT_PROMPT = [
  "Você classifica UMA mensagem de WhatsApp de um cliente de ótica que chegou logo depois de o atendimento terminar",
  "(conversa encerrada, pesquisa de satisfação respondida ou conversa removida pela equipe).",
  "Responda só JSON: {\"cortesia\": true|false, \"motivo\": \"frase curta\"}.",
  "cortesia = true quando a mensagem só agradece, se despede, elogia, retribui ou confirma (ex.: \"Disponham!\", \"Disponha\",",
  "\"Nós que agradecemos\", \"Valeu, até a próxima\", \"Tmj\", \"Amém, bom dia pra vocês\", \"Ótimo atendimento\", emojis).",
  "Palavras de cortesia NUNCA são nome de pessoa nem pedido para falar com alguém.",
  "cortesia = false quando há qualquer pedido, pergunta, assunto novo, reclamação, dado para o atendimento ou dúvida",
  "(ex.: \"Disponham! Vocês têm lente de contato?\", \"quero ver um óculos\", \"meu pedido chegou?\").",
  "Na dúvida, false: é melhor abrir atendimento do que deixar o cliente sem resposta.",
].join("\n");

/** Lê a resposta da IA; qualquer coisa fora do formato vale como "não é cortesia" (abre o atendimento). */
export function parseCourtesyVerdict(value: unknown): boolean {
  return !!value && typeof value === "object" && (value as { cortesia?: unknown }).cortesia === true;
}
