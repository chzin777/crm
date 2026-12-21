import "server-only";
import { prisma } from "@/lib/prisma";
import { createTemplate, listTemplates, type WhatsAppTemplate } from "@/lib/meta-whatsapp";
import type { ResolvedTemplate } from "@/lib/automations/engine";
import { npsFirstName, type NpsSurveyType } from "@/lib/nps-scale";
import { isZeissStoreCode, ZEISS_NPS_TEMPLATES, type ZeissSurveyType } from "@/lib/nps-zeiss-text";

const CHECK_MS = 5 * 60_000;
let approved = new Set<string>();
let checkedAt = 0;
let requested = false;

/** A venda é de uma ZEISS Vision Center? (código da loja no VMSet) */
export async function isZeissStore(code: string | null | undefined) {
  if (!code?.trim()) return false;
  return isZeissStoreCode(await prisma.store.findMany({ select: { name: true } }), code);
}

/** Cria na Meta os modelos que faltam (uma vez por processo; nome repetido a Meta recusa) e atualiza os aprovados. */
export async function refreshZeissTemplates(now = Date.now()) {
  if (now - checkedAt < CHECK_MS) return;
  checkedAt = now;
  const list: WhatsAppTemplate[] = await listTemplates();
  approved = new Set(list.filter((item) => item.status === "APPROVED" && item.language === "pt_BR").map((item) => item.name));
  if (requested) return;
  requested = true;
  for (const spec of Object.values(ZEISS_NPS_TEMPLATES)) {
    if (list.some((item) => item.name === spec.name && item.language === spec.language)) continue;
    try {
      await createTemplate(spec);
      console.info(`[nps:zeiss] modelo ${spec.name} enviado para aprovação da Meta`);
    } catch (error) {
      console.error(`[nps:zeiss] falha ao criar o modelo ${spec.name}:`, error instanceof Error ? error.message : error);
    }
  }
}

/** Modelo da ZEISS Vision Center já aprovado; null = ainda não dá para enviar com a janela de 24 h fechada. */
export async function zeissTemplate(surveyType: NpsSurveyType, name: string | null): Promise<ResolvedTemplate | null> {
  const spec = ZEISS_NPS_TEMPLATES[surveyType as ZeissSurveyType];
  if (!spec) return null;
  await refreshZeissTemplates().catch((error) => console.error("[nps:zeiss] modelos:", error instanceof Error ? error.message : error));
  if (!approved.has(spec.name)) return null;
  return { name: spec.name, language: spec.language, category: spec.category, body: spec.body, footer: spec.footer, params: ["primeiro_nome"], hasImage: false, headerText: null, headerImageUrl: null, values: [npsFirstName(name) || "cliente"] };
}
