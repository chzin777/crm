/** Indicação Premiada: tipos, rótulos e regras puras (usados no servidor, na tela e nos testes). */

export const REFERRER_BENEFITS = ["PERCENTUAL_DESCONTO", "VALOR_FIXO", "BRINDE_PRODUTO", "CREDITO_LOJA"] as const;
export const REFERRED_BENEFITS = ["BRINDE_OCULOS", "PERCENTUAL_DESCONTO", "VALOR_FIXO", "VOUCHER"] as const;
export type ReferrerBenefit = (typeof REFERRER_BENEFITS)[number];
export type ReferredBenefit = (typeof REFERRED_BENEFITS)[number];

export const BENEFIT_LABELS: Record<string, string> = {
  PERCENTUAL_DESCONTO: "Desconto em %",
  VALOR_FIXO: "Desconto em R$",
  BRINDE_PRODUTO: "Brinde (produto)",
  CREDITO_LOJA: "Crédito na loja",
  BRINDE_OCULOS: "Óculos de brinde",
  VOUCHER: "Voucher",
};

export const REFERRAL_STATUSES = ["CLICADO", "LEAD_ATENDIDO", "AGUARDANDO_COMPRA", "CONVERTIDO_VALIDADO", "PREMIO_LIBERADO", "PREMIO_RESGATADO", "EXPIRADO", "CANCELADO"] as const;
export type ReferralStatus = (typeof REFERRAL_STATUSES)[number];

export const STATUS_LABELS: Record<ReferralStatus, string> = {
  CLICADO: "Clicou no link",
  LEAD_ATENDIDO: "Chamou no WhatsApp",
  AGUARDANDO_COMPRA: "Aguardando compra",
  CONVERTIDO_VALIDADO: "Compra confirmada",
  PREMIO_LIBERADO: "Prêmio liberado",
  PREMIO_RESGATADO: "Prêmio entregue",
  EXPIRADO: "Passou do prazo",
  CANCELADO: "Cancelada",
};

/** Etapas do funil na ordem (as finais negativas ficam fora). */
export const FUNNEL_STEPS: ReferralStatus[] = ["CLICADO", "LEAD_ATENDIDO", "AGUARDANDO_COMPRA", "CONVERTIDO_VALIDADO", "PREMIO_LIBERADO", "PREMIO_RESGATADO"];

/** Indicações ainda à espera da compra (podem expirar e ser validadas pelo ERP). */
export const OPEN_STATUSES: ReferralStatus[] = ["CLICADO", "LEAD_ATENDIDO", "AGUARDANDO_COMPRA"];
/** Compras que já contam como indicação premiada (limite por indicador). */
export const CONVERTED_STATUSES: ReferralStatus[] = ["CONVERTIDO_VALIDADO", "PREMIO_LIBERADO", "PREMIO_RESGATADO"];

export const stepIndex = (status: string) => FUNNEL_STEPS.indexOf(status as ReferralStatus);

/** Código de indicação: 6 a 12 letras/números sem caracteres ambíguos. */
export const CODE_PATTERN = /^[A-Z0-9]{6,12}$/;
const REF_TAG = /\[\s*REF\s*[:\-]\s*([A-Za-z0-9]{6,12})\s*\]/i;

/** Extrai o código da mensagem do lead ("... [REF:AB12CD34]"), ou null. */
export function extractReferralCode(text: string | null | undefined): string | null {
  const match = (text ?? "").match(REF_TAG);
  return match ? match[1].toUpperCase() : null;
}

/** Mensagem pré-preenchida no WhatsApp com o identificador rastreável. */
export function prefilledMessage(welcome: string, code: string, referrerFirstName: string) {
  const base = welcome.trim() || `Olá! Vim pela indicação de ${referrerFirstName || "um amigo"} e quero saber do meu presente.`;
  return `${base.replace(/\{indicador\}/gi, referrerFirstName || "um amigo")} [REF:${code}]`;
}

export const firstName = (name: string | null | undefined) => (name ?? "").trim().split(/\s+/)[0] ?? "";

const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Texto curto do prêmio ("10% de desconto", "R$ 50,00 de crédito", "Óculos de sol de brinde"). */
export function benefitText(type: string, value: number | null, description: string) {
  const extra = description.trim();
  switch (type) {
    case "PERCENTUAL_DESCONTO":
      return value ? `${value.toLocaleString("pt-BR")}% de desconto${extra ? ` (${extra})` : ""}` : extra || "Desconto";
    case "VALOR_FIXO":
      return value ? `${brl(value)} de desconto${extra ? ` (${extra})` : ""}` : extra || "Desconto";
    case "CREDITO_LOJA":
      return value ? `${brl(value)} de crédito na loja${extra ? ` (${extra})` : ""}` : extra || "Crédito na loja";
    case "VOUCHER":
      return value ? `Voucher de ${brl(value)}${extra ? ` (${extra})` : ""}` : extra || "Voucher";
    case "BRINDE_OCULOS":
      return extra || "Óculos de brinde";
    case "BRINDE_PRODUTO":
      return extra || "Brinde";
    default:
      return extra || BENEFIT_LABELS[type] || type;
  }
}

export type ScopeRule = { scopeType: string; scopeCategories: string[]; scopeBrands: string[]; scopeProductCodes: string[] };
export type SaleItem = { productCode: string; category: string; brand: string; amount: number };

const norm = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").trim().toUpperCase();

/** Item da venda entra na regra? Geral: qualquer item; por produto: categoria, marca ou código listados. */
export function itemInScope(rule: ScopeRule, item: SaleItem) {
  if (rule.scopeType !== "produtos") return true;
  const categories = rule.scopeCategories.map(norm);
  const brands = rule.scopeBrands.map(norm);
  const codes = rule.scopeProductCodes.map(norm);
  if (!categories.length && !brands.length && !codes.length) return true;
  return (codes.length > 0 && codes.includes(norm(item.productCode)))
    || (categories.length > 0 && categories.includes(norm(item.category)))
    || (brands.length > 0 && brands.includes(norm(item.brand)));
}

/** Valor da compra que conta para a regra (só os itens no escopo). */
export const eligibleAmount = (rule: ScopeRule, items: SaleItem[]) => items.filter((item) => itemInScope(rule, item)).reduce((sum, item) => sum + item.amount, 0);

/** Telefone só com dígitos, sem 55 e sem o 9º dígito: chave para comparar o mesmo número escrito de formas diferentes. */
export function phoneKey(phone: string | null | undefined) {
  let digits = (phone ?? "").replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length >= 12) digits = digits.slice(2);
  if (digits.length === 11 && digits[2] === "9") digits = digits.slice(0, 2) + digits.slice(3);
  return digits;
}

/** Autoindicação: o indicado tem o mesmo telefone ou CPF do indicador. */
export function isSelfReferral(referrer: { phone?: string | null; cpf?: string | null }, referred: { phone?: string | null; cpf?: string | null }) {
  const a = phoneKey(referrer.phone);
  const b = phoneKey(referred.phone);
  if (a.length >= 8 && a === b) return true;
  const cpfA = (referrer.cpf ?? "").replace(/\D/g, "");
  const cpfB = (referred.cpf ?? "").replace(/\D/g, "");
  return cpfA.length === 11 && cpfA === cpfB;
}

/** Campanha vale hoje (ativa e dentro da vigência, datas em YYYY-MM-DD)? */
export function campaignIsLive(campaign: { isActive: boolean; startsAt: string | null; endsAt: string | null }, today: string) {
  if (!campaign.isActive) return false;
  if (campaign.startsAt && today < campaign.startsAt) return false;
  if (campaign.endsAt && today > campaign.endsAt) return false;
  return true;
}

/** Parâmetros do modelo de aviso ao indicador, na ordem {{1}}..{{4}} (o envio usa só os que o modelo tem). */
export const NOTIFY_PARAMS = ["Nome do indicador", "Nome do indicado", "Prêmio do indicador", "Código de resgate"] as const;
export const notifyParams = (input: { referrerName: string; referredName: string; prize: string; code: string }) => [firstName(input.referrerName) || "Cliente", firstName(input.referredName) || "seu amigo", input.prize, input.code];

/** Quantas variáveis {{n}} o corpo do modelo tem. */
export const templateVariableCount = (body: string) => new Set([...body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((match) => match[1])).size;
