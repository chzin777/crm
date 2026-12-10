/**
 * Modelos de retomada da janela de 24h no /chat: só saudação / reabertura de atendimento, sem campanha
 * promocional, cobrança, aviso de pedido ou pesquisa.
 *
 * Ordem de decisão:
 * 1. Lista escolhida em Automações > Menu do WhatsApp > Janela de 24h (ChatMenuSettings.resumeTemplates): vale ela.
 * 2. Sem lista: classificação automática pelo nome e pelo texto do modelo aprovado.
 * 3. Nada classificado: todos os aprovados (o atendente nunca fica sem como retomar a conversa).
 */
export type ResumeTemplateCandidate = { name: string; language: string; status: string; body: string; category?: string | null };

export type ResumeTemplateSource = "configured" | "automatic" | "all";

const plain = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Nome de modelo de outro propósito: avisos de pedido, NPS, cobrança, datas comemorativas, promoções e lançamentos. */
const OTHER_PURPOSE_NAME = [
  /^loja_/, /^nps_/, /cobranc/, /boleto/, /parcela/, /fatura/, /inadimpl/, /pagamento/, /pedido/,
  /aniversari/, /black/, /promo/, /desconto/, /lancament/, /lan_amento/, /catalogo/, /colecao/, /convite/, /cupom/, /oferta/, /campanha/,
];

/** Texto claramente promocional ou de cobrança/pedido (mesmo com nome neutro). */
const OTHER_PURPOSE_BODY = [/boleto/, /parcela/, /fatura/, /black friday/, /\d+\s?% ?off/, /cupom/, /lancamento/, /pedido #/, /aniversario/];

/** Sinais de saudação / retomada de atendimento no nome ou no início do texto. */
const RESUME_SIGNS = [
  /abertura/, /retomad/, /retom/, /reabert/, /reabrir/, /saudac/, /retorno/, /fim_de_semana/, /fim de semana/, /acompanhamento/,
  /entrando em contato/, /mandou mensagem/, /seu (ultimo )?atendimento/, /continuar (o |seu |nosso )?atendimento/, /falar com voce/,
];

export function looksLikeResumeTemplate(template: Pick<ResumeTemplateCandidate, "name" | "body">) {
  const name = plain(template.name);
  const body = plain(template.body).slice(0, 400);
  if (OTHER_PURPOSE_NAME.some((rule) => rule.test(name)) || OTHER_PURPOSE_BODY.some((rule) => rule.test(body))) return false;
  return RESUME_SIGNS.some((rule) => rule.test(name) || rule.test(body));
}

const key = (template: { name: string; language: string }) => `${template.name}|${template.language}`;

/** Aceita "nome" (qualquer idioma) ou "nome|idioma" na lista configurada. */
const matchesConfigured = (template: ResumeTemplateCandidate, configured: string[]) =>
  configured.includes(template.name) || configured.includes(key(template));

export function pickResumeTemplates<T extends ResumeTemplateCandidate>(templates: T[], configured: string[] = []): { templates: T[]; source: ResumeTemplateSource } {
  const approved = templates.filter((template) => template.status === "APPROVED");
  const chosen = configured.map((item) => item.trim()).filter(Boolean);
  if (chosen.length) {
    const picked = approved.filter((template) => matchesConfigured(template, chosen));
    if (picked.length) return { templates: picked, source: "configured" };
  }
  const automatic = approved.filter(looksLikeResumeTemplate);
  if (automatic.length) return { templates: automatic, source: "automatic" };
  return { templates: approved, source: "all" };
}

/** Nome do modelo legível para o atendente: "abertura_conversa" → "Abertura conversa". */
export function templateLabel(name: string) {
  const text = name.replace(/_+/g, " ").replace(/\s+/g, " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : name;
}
