import "server-only";
import { prisma } from "@/lib/prisma";
import { createTemplate, listTemplates, sendTemplate, type WhatsAppTemplate } from "@/lib/meta-whatsapp";
import { isWindowOpen } from "@/lib/chat/conversation";
import { chatPhone, recordDispatchInChat } from "@/lib/chat/dispatch-history";
import { attachSurveyConversation, releaseAutomationSurvey, reserveAutomationSurvey, sendNpsList } from "@/lib/chat/nps";
import { recordNpsDispatch } from "@/lib/nps-dispatch";
import { openPurchaseDenial } from "@/lib/purchase-denial-db";
import { NPS_COMPANY, NPS_SUBJECT, NPS_TEMPLATE, NPS_TEMPLATES, buildNpsList, npsFirstName } from "@/lib/nps-scale";

/**
 * NPS da compra no site: 2 dias depois de o pedido da loja online ser concluído (entregue ou retirado), pergunta
 * "De 0 a 10, qual nota você dá para a experiência de comprar e receber nossos produtos pelo e-commerce?".
 * Janela de 24 h aberta = lista interativa; fechada = modelo oficial (nps_compra_site; até ele ser aprovado, o modelo
 * genérico nps_avaliacao_0_10). Uma pesquisa por pedido (reserva em CommerceSyncRecord "nps-site" + índice único
 * orderKey/surveyType), no máximo uma por cliente a cada 30 dias, nunca para quem pediu para sair.
 */

const AUTHOR = "Loja online";
const DELAY_DAYS = 2;
/** Pedidos concluídos há mais tempo que isso não recebem mais a pesquisa. */
const MAX_AGE_DAYS = 30;
const REPEAT_DAYS = 30;
const BATCH = 10;
const SWEEP_MS = 5 * 60_000;

type Candidate = { orderId: string; contactId: string; name: string | null; phone: string };

let lastSweep = 0;
let templateRequested = false;

/** Segunda a sábado, das 9h às 20h (horário de Brasília). */
function businessHours(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? -1);
  const weekday = parts.find((part) => part.type === "weekday")?.value;
  return weekday !== "Sun" && hour >= 9 && hour < 20;
}

async function candidates() {
  return prisma.$queryRaw<Candidate[]>`
    SELECT o."sourceId" AS "orderId", c.id AS "contactId", c.name, c.phone
    FROM "CommerceSyncRecord" n
    JOIN "CommerceSyncRecord" o ON o."recordType" = 'order' AND o."sourceId" = split_part(n."sourceId", ':', 1)
    JOIN "Contact" c ON c."ecommerceCustomerId" = substring(o."customerSourceId" FROM 11)
    WHERE n."recordType" = 'order-notify' AND n."sourceId" LIKE '%:completed'
      AND n."updatedAt" <= now() - make_interval(days => ${DELAY_DAYS})
      AND n."updatedAt" >= now() - make_interval(days => ${MAX_AGE_DAYS})
      AND o."customerSourceId" LIKE 'ecommerce:%'
      AND o.payload->>'status' = 'completed'
      AND c.phone IS NOT NULL AND c."marketingOptOut" = false AND c."invalidWhatsApp" = false
      AND NOT EXISTS (SELECT 1 FROM "CommerceSyncRecord" x WHERE x."recordType" = 'nps-site' AND x."sourceId" = o."sourceId")
    ORDER BY n."updatedAt"
    LIMIT ${BATCH}
  `;
}

/** Modelo aprovado: o próprio da compra no site; senão o genérico de 0 a 10 com o assunto do site no {{3}}. */
function pickTemplate(list: WhatsAppTemplate[]) {
  const approved = (name: string) => list.find((item) => item.name === name && item.language === "pt_BR" && item.status === "APPROVED");
  const own = approved(NPS_TEMPLATES.ECOMMERCE.name);
  if (own) return { template: own, params: (first: string) => [first] };
  const generic = approved(NPS_TEMPLATE.name);
  if (generic) return { template: generic, params: (first: string) => [first, NPS_COMPANY, NPS_SUBJECT.ECOMMERCE] };
  return null;
}

/** Envia o modelo da pesquisa para aprovação da Meta (uma vez por processo; nome repetido a Meta recusa). */
async function requestTemplate(list: WhatsAppTemplate[]) {
  if (templateRequested) return;
  templateRequested = true;
  const spec = NPS_TEMPLATES.ECOMMERCE;
  if (list.some((item) => item.name === spec.name && item.language === spec.language)) return;
  try {
    await createTemplate({ name: spec.name, language: spec.language, category: spec.category, body: spec.body, footer: spec.footer, examples: spec.examples });
    console.info(`[nps:site] modelo ${spec.name} enviado para aprovação da Meta`);
  } catch (error) {
    console.error(`[nps:site] falha ao criar o modelo ${spec.name}:`, error instanceof Error ? error.message : error);
  }
}

async function sendOne(item: Candidate, chosen: ReturnType<typeof pickTemplate>) {
  const phone = chatPhone(item.phone);
  if (phone.length < 12) return;
  const conversation = await prisma.chatConversation.findUnique({ where: { openKey: item.contactId }, select: { id: true, phone: true, lastInboundAt: true } });
  const windowOpen = !!conversation && isWindowOpen(conversation.lastInboundAt);
  // Sem janela e sem modelo aprovado: fica para a próxima varredura (sem reservar o pedido).
  if (!windowOpen && !chosen) return;

  const claim = await prisma.commerceSyncRecord.createMany({
    data: { recordType: "nps-site", sourceId: item.orderId, payload: { status: "enviando" } },
    skipDuplicates: true,
  });
  if (!claim.count) return;
  const save = (status: string, extra: Record<string, unknown> = {}) => prisma.commerceSyncRecord.update({
    where: { recordType_sourceId: { recordType: "nps-site", sourceId: item.orderId } },
    data: { payload: { status, ...extra, at: new Date().toISOString() } as never },
  });

  const recent = await prisma.npsFeedback.findFirst({
    where: { contactId: item.contactId, surveyType: "ECOMMERCE", createdAt: { gte: new Date(Date.now() - REPEAT_DAYS * 86_400_000) } },
    select: { id: true },
  });
  if (recent) return void await save("repetido");

  if (await openPurchaseDenial(phone)) return void await save("compra_nao_reconhecida");

  const orderKey = `site-${item.orderId.slice(0, 8).toUpperCase()}`;
  const survey = await reserveAutomationSurvey({ contactId: item.contactId, phone, surveyType: "ECOMMERCE", orderKey, store: AUTHOR });
  if (!survey) return void await save("ja_enviada");

  try {
    if (windowOpen && conversation) {
      const sent = await sendNpsList(conversation, buildNpsList("ECOMMERCE", item.name), AUTHOR);
      if (sent && sent.delivery !== "failed") {
        await attachSurveyConversation(survey.id, conversation.id);
        await recordNpsDispatch({ surveyType: "ECOMMERCE", source: "automacao", contactId: item.contactId, phone, feedbackId: survey.id, chatMessageId: sent.id, externalId: sent.externalId });
        return void await save("enviado", { via: "lista" });
      }
      // Lista recusada: segue pelo modelo oficial.
    }
    if (!chosen) throw new Error("Janela de 24 h fechada e nenhum modelo de NPS aprovado pela Meta.");
    const params = chosen.params(npsFirstName(item.name) || "cliente");
    const result = await sendTemplate(phone, chosen.template.name, chosen.template.language, params);
    const externalId = result.messages?.[0]?.id ?? null;
    const text = params.reduce((body, value, index) => body.replaceAll(`{{${index + 1}}}`, value), chosen.template.body);
    const conversationId = await recordDispatchInChat({ contactId: item.contactId, phone, text, externalId, authorName: AUTHOR, template: { name: chosen.template.name, language: chosen.template.language } });
    await attachSurveyConversation(survey.id, conversationId);
    await recordNpsDispatch({ surveyType: "ECOMMERCE", source: "automacao", contactId: item.contactId, phone, feedbackId: survey.id, externalId });
    await save("enviado", { via: chosen.template.name });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Falha no envio";
    await releaseAutomationSurvey(survey.id);
    await recordNpsDispatch({ surveyType: "ECOMMERCE", source: "automacao", contactId: item.contactId, phone, failed: true, failureReason: reason });
    await save("falhou", { error: reason.slice(0, 500) });
    console.error(`[nps:site] pedido ${item.orderId}:`, reason);
  }
}

/** Varredura (relógio do processo, a cada 5 min): as duas cores do blue/green podem rodar, a reserva evita envio em dobro. */
export async function runSiteNpsSweep(now = Date.now()) {
  if (now - lastSweep < SWEEP_MS) return 0;
  lastSweep = now;
  // Pede a aprovação do modelo próprio logo no primeiro ciclo, para ele já estar aprovado quando o 1º pedido vencer os 2 dias.
  if (!templateRequested) await requestTemplate(await listTemplates().catch(() => [] as WhatsAppTemplate[]));
  if (!businessHours(new Date(now))) return 0;
  const list = await candidates();
  if (!list.length) return 0;
  const templates = await listTemplates().catch(() => [] as WhatsAppTemplate[]);
  const chosen = pickTemplate(templates);
  if (!templates.some((item) => item.name === NPS_TEMPLATES.ECOMMERCE.name)) await requestTemplate(templates);
  for (const item of list) {
    try {
      await sendOne(item, chosen);
    } catch (error) {
      console.error(`[nps:site] pedido ${item.orderId}:`, error instanceof Error ? error.message : error);
    }
  }
  return list.length;
}
