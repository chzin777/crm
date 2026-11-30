import { requireModule } from "@/lib/api-auth";
import { billingErrorResponse } from "@/lib/billing/api";
import { approvedTemplates } from "@/lib/billing/service";
import { templateParamCount } from "@/lib/billing/rules";

/** Modelos aprovados na Meta (a cobrança sai fora da janela de 24 h), sem mídia no cabeçalho. */
export async function GET() {
  const guard = await requireModule("financeiro");
  if (guard.response) return guard.response;
  try {
    const templates = (await approvedTemplates())
      .filter((template) => (!template.headerFormat || template.headerFormat === "TEXT") && !/\{\{\d+\}\}/.test(template.headerText ?? ""))
      .map((template) => ({ name: template.name, language: template.language, category: template.category, body: template.body, params: templateParamCount(template.body),
        headerText: template.headerText || null, footer: template.footer || null, buttons: template.buttons.map((button) => button.text).filter(Boolean) }));
    return Response.json({ templates });
  } catch (error) {
    return billingErrorResponse(error, "templates");
  }
}
