/**
 * Motivos de falha do envio do NPS em português, agrupados pelo código da Meta (variações do mesmo erro viram um
 * motivo só). Puro: API e tela de /nps. Testado em tests/nps-failures.test.ts.
 */
import { describeFailure, metaErrorCode } from "@/lib/chat/meta-failure";

export type NpsFailureGroup = { key: string; title: string; hint: string; code: number | null };

const FRIENDLY: Record<number, { title: string; hint: string }> = {
  131026: {
    title: "Não foi possível entregar no WhatsApp",
    hint: "Número sem WhatsApp, indisponível ou com o aplicativo sem receber mensagens (termos não aceitos, app desatualizado ou bloqueio).",
  },
  131047: {
    title: "Fora da janela de 24 horas",
    hint: "O cliente não respondeu nas últimas 24 horas; nesse caso a Meta só aceita o envio de um modelo aprovado.",
  },
  131049: { title: "Segurada pela Meta", hint: "A Meta limitou o envio para não saturar o cliente com mensagens." },
  131050: { title: "Cliente bloqueou mensagens de marketing", hint: "O cliente parou de receber mensagens de marketing desta empresa." },
  130472: { title: "Número em teste da Meta", hint: "A Meta incluiu o número em um experimento e não entrega mensagens de marketing." },
  131000: { title: "Falha passageira da Meta", hint: "Instabilidade na Meta no momento do envio." },
  130429: { title: "Limite de envio da Meta atingido", hint: "Muitas mensagens em pouco tempo; a Meta pediu para aguardar." },
  131021: { title: "Envio para o próprio número da empresa", hint: "Não é possível enviar a pesquisa para o número que dispara as mensagens." },
};

/** Testado com e sem o 9º dígito: a Meta recusou as duas formas do número. */
export const triedBothVariants = (reason: string | null | undefined) => /testado com e sem o 9º dígito/i.test(reason ?? "");

/** Grupo do motivo: pelo código da Meta (mesmo erro em textos diferentes = um grupo) ou pelo texto, sem o código. */
export function failureGroup(reason: string | null | undefined): NpsFailureGroup {
  const raw = (reason ?? "").trim();
  if (!raw) return { key: "sem-motivo", title: "Sem motivo informado", hint: "A Meta não informou o motivo da falha.", code: null };
  // "(#131047) ...", "131026: ..." ou só o texto em inglês da Meta.
  const leading = raw.match(/^(1\d{5})\s*:/);
  const code = metaErrorCode(raw) ?? (leading ? Number(leading[1]) : null);
  if (code && FRIENDLY[code]) return { key: `meta-${code}`, ...FRIENDLY[code], code };
  const described = describeFailure(raw);
  if (code) return { key: `meta-${code}`, title: described.text, hint: "Erro informado pela Meta.", code };
  const text = raw.replace(/\s*\[testado com e sem o 9º dígito\]\s*/i, "").replace(/[.\s]+$/, "");
  return { key: `texto-${text.toLowerCase()}`, title: text || "Falha no envio", hint: "Detalhe informado no envio.", code: null };
}

/** Observação de cada tentativa: 9º dígito testado e o texto técnico original (discreto). */
export function failureNote(reason: string | null | undefined) {
  return {
    bothVariants: triedBothVariants(reason),
    technical: (reason ?? "").replace(/\s*\[testado com e sem o 9º dígito\]\s*/i, "").trim() || null,
  };
}

/** Motivos agrupados, do mais frequente; a soma das contagens é o total de falhas. */
export function groupFailures(rows: { status: string; failureReason?: string | null }[], limit = 8) {
  const groups = new Map<string, NpsFailureGroup & { count: number; bothVariants: number }>();
  for (const row of rows) {
    if (row.status !== "failed") continue;
    const group = failureGroup(row.failureReason);
    const current = groups.get(group.key) ?? { ...group, count: 0, bothVariants: 0 };
    current.count += 1;
    if (triedBothVariants(row.failureReason)) current.bothVariants += 1;
    groups.set(group.key, current);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count).slice(0, limit);
}
