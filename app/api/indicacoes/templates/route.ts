import { requireReferralRules } from "@/lib/referrals/api";
import { listTemplates } from "@/lib/meta-whatsapp";
import { templateVariableCount } from "@/lib/referrals/shared";

/** Modelos aprovados na Meta para o aviso ao indicador (com quantas variáveis cada um usa). */
export async function GET() {
  const guard = await requireReferralRules();
  if (guard.response) return guard.response;
  const templates = await listTemplates().catch(() => []);
  return Response.json({
    data: templates.filter((item) => item.status === "APPROVED").map((item) => ({ name: item.name, language: item.language, category: item.category, body: item.body, variables: templateVariableCount(item.body) })),
  });
}
