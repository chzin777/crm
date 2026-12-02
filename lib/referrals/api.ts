import "server-only";
import { z } from "zod";
import { requireModule, requirePermission } from "@/lib/api-auth";
import { ReferralError } from "@/lib/referrals/server";
import { REFERRED_BENEFITS, REFERRER_BENEFITS } from "@/lib/referrals/shared";

/** Ver a Indicação Premiada (módulo em /permissoes). */
export const requireReferrals = () => requireModule("indicacoes");
/** Criar/editar campanhas e regras. */
export const requireReferralRules = () => requirePermission("indicacoes.regras");
/** Baixa de prêmios, liberar e cancelar indicações. */
export const requireReferralRedemptions = () => requirePermission("indicacoes.resgates");

export const actorOf = (user: { name?: string | null; email?: string | null; id: string }) => ({ id: user.id, name: user.name || user.email || user.id });

export function referralErrorResponse(error: unknown, scope: string) {
  if (error instanceof ReferralError) return Response.json({ error: error.message }, { status: error.status });
  console.error(`[indicacoes] ${scope}:`, error);
  return Response.json({ error: "Não foi possível concluir agora." }, { status: 500 });
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida.").nullable().default(null);
const list = z.array(z.string().trim().min(1).max(80)).max(200).default([]);
const money = z.number().min(0).max(1_000_000).nullable().default(null);

export const campaignBody = z.object({
  name: z.string().trim().min(3, "Dê um nome à campanha.").max(120),
  description: z.string().trim().max(1000).default(""),
  isActive: z.boolean().default(false),
  startsAt: day,
  endsAt: day,
  scopeType: z.enum(["geral", "produtos"]).default("geral"),
  scopeCategories: list,
  scopeBrands: list,
  scopeProductCodes: list,
  referrerBenefitType: z.enum(REFERRER_BENEFITS),
  referrerBenefitValue: money,
  referrerBenefitDescription: z.string().trim().max(300).default(""),
  referrerBenefitRules: z.string().trim().max(1000).default(""),
  referredBenefitType: z.enum(REFERRED_BENEFITS),
  referredBenefitValue: money,
  referredBenefitDescription: z.string().trim().max(300).default(""),
  referredEligibleItems: z.string().trim().max(1000).default(""),
  minPurchaseAmount: z.number().min(0).max(1_000_000).default(0),
  requiredOrderStatus: z.enum(["faturado", "pedido"]).default("faturado"),
  validityDays: z.number().int().min(1).max(365).default(30),
  maxRewardsPerReferrer: z.number().int().min(1).max(1000).nullable().default(null),
  blockSelfReferral: z.boolean().default(true),
  autoRelease: z.boolean().default(true),
  captureMode: z.enum(["whatsapp", "formulario"]).default("whatsapp"),
  welcomeMessage: z.string().trim().max(500).default(""),
  notifyTemplateName: z.string().trim().max(200).nullable().default(null),
  notifyTemplateLanguage: z.string().trim().max(20).nullable().default(null),
}).superRefine((value, context) => {
  if (value.startsAt && value.endsAt && value.endsAt < value.startsAt) context.addIssue({ code: "custom", path: ["endsAt"], message: "O fim da vigência é antes do início." });
  if (value.scopeType === "produtos" && !value.scopeCategories.length && !value.scopeBrands.length && !value.scopeProductCodes.length) {
    context.addIssue({ code: "custom", path: ["scopeType"], message: "Informe ao menos uma categoria, marca ou código de produto." });
  }
  for (const [type, amount, label] of [[value.referrerBenefitType, value.referrerBenefitValue, "indicador"], [value.referredBenefitType, value.referredBenefitValue, "indicado"]] as const) {
    if (["PERCENTUAL_DESCONTO", "VALOR_FIXO", "CREDITO_LOJA", "VOUCHER"].includes(type) && !amount) context.addIssue({ code: "custom", path: ["value"], message: `Informe o valor do prêmio do ${label}.` });
    if (type === "PERCENTUAL_DESCONTO" && amount && amount > 100) context.addIssue({ code: "custom", path: ["value"], message: `Desconto do ${label} acima de 100%.` });
  }
  if (!!value.notifyTemplateName !== !!value.notifyTemplateLanguage) context.addIssue({ code: "custom", path: ["notifyTemplateName"], message: "Modelo de aviso incompleto." });
});

export function campaignData(input: z.infer<typeof campaignBody>) {
  return { ...input, startsAt: input.startsAt ? new Date(`${input.startsAt}T00:00:00Z`) : null, endsAt: input.endsAt ? new Date(`${input.endsAt}T00:00:00Z`) : null };
}
