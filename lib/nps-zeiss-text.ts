import { storeErpCode } from "@/lib/stores";

/**
 * Lojas ZEISS Vision Center (no VMSet, "LJ 34-ZVC MARISTA..."): o cliente comprou na ZEISS e não reconhece o nome
 * Óticas Brasil, então a pesquisa pós-compra se apresenta como ZEISS Vision Center.
 */
export const ZEISS_BRAND = "ZEISS Vision Center";
export type ZeissSurveyType = "ATENDIMENTO" | "PRODUTO_ADAPTACAO";

export function isZeissStoreCode(stores: { name: string }[], code: string) {
  const normalized = code.trim().replace(/^0+(?=\d)/, "");
  return stores.some((store) => /\bZVC\b/i.test(store.name) && storeErpCode(store.name) === normalized);
}

const base = { language: "pt_BR", category: "UTILITY" as const, footer: "Sua opinião nos ajuda a melhorar", examples: ["Maria"] };

/** Modelos oficiais (janela de 24 h fechada): {{1}} = primeiro nome. */
export const ZEISS_NPS_TEMPLATES: Record<ZeissSurveyType, typeof base & { name: string; body: string }> = {
  ATENDIMENTO: {
    ...base,
    name: "nps_zeiss_30min_atendimento",
    body: `Olá, {{1}}! Aqui é da ${ZEISS_BRAND}. Obrigado pela sua visita hoje. Como foi o seu atendimento? Responda com uma nota de 0 a 10, em que 0 é muito insatisfeito e 10 é muito satisfeito. É só enviar o número nesta conversa.`,
  },
  PRODUTO_ADAPTACAO: {
    ...base,
    name: "nps_zeiss_30dias_experiencia",
    body: `Olá, {{1}}! Aqui é da ${ZEISS_BRAND}. Já faz 30 dias da sua compra e queremos saber como está a sua experiência com os óculos, do conforto à adaptação das lentes. De 0 a 10, qual nota você dá? Considere 0 para muito insatisfeito e 10 para muito satisfeito. É só responder com o número.`,
  },
};

/** Texto da lista interativa (janela de 24 h aberta). */
export const ZEISS_LIST_BODY: Record<ZeissSurveyType, string> = {
  ATENDIMENTO: `Olá, {{nome}}! 😊 Aqui é da ${ZEISS_BRAND}. Passando rapidinho para saber como foi sua experiência com a nossa equipe hoje. Toque no botão abaixo e escolha uma nota de 0 a 10:`,
  PRODUTO_ADAPTACAO: `Olá, {{nome}}! 😊 Aqui é da ${ZEISS_BRAND}. Já faz 30 dias desde a sua compra e queremos saber como você está se adaptando aos seus óculos! Toque no botão abaixo e escolha uma nota de 0 a 10:`,
};
