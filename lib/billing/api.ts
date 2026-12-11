import "server-only";
import { BillingError, type CampaignInput } from "@/lib/billing/service";
import { parseBrand, parseCallNumber, parseFilters, parseVariables } from "@/lib/billing/rules";

/** Erro de regra vira 4xx com a mensagem; o resto vira 500 genérico (com log). */
export function billingErrorResponse(error: unknown, scope: string) {
  if (error instanceof BillingError) return Response.json({ error: error.message }, { status: error.status });
  console.error(`[financeiro/${scope}]`, error);
  return Response.json({ error: "Não foi possível concluir. Tente novamente." }, { status: 500 });
}

/** Corpo da tela de campanha → entrada validada. */
export function parseCampaignInput(body: Record<string, unknown>): CampaignInput {
  const parsed = parseFilters(body.filters);
  if (!parsed.ok) throw new BillingError(parsed.error);
  const callNumber = parseCallNumber(body.callNumber) ?? 1;
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : `Cobrança ${callNumber}ª chamada`;
  return {
    name, callNumber, filters: parsed.filters, allowSkip: callNumber > 1 && body.allowSkip === true,
    templateName: typeof body.templateName === "string" ? body.templateName.trim() || undefined : undefined,
    templateLanguage: typeof body.templateLanguage === "string" ? body.templateLanguage.trim() || undefined : undefined,
    variables: parseVariables(body.variables),
    brand: parseBrand(body.brand),
  };
}
