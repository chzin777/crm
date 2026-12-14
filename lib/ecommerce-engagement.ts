import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { createTemplate, listTemplates, sendTemplate, type WhatsAppTemplate } from "@/lib/meta-whatsapp";
import { chatPhone, recordDispatchInChat } from "@/lib/chat/dispatch-history";
import { phoneVariants } from "@/lib/chat/phone";

/**
 * Mensagens da loja online pelo WhatsApp que não são aviso de pedido:
 * - "Avise-me quando chegar": o e-commerce manda stock.back_in quando o produto pedido volta ao estoque;
 * - sacola abandonada: lembrete de 3 a 24 horas depois da última mudança na sacola (cliente com conta), sem pedido
 *   feito depois, no máximo 1 a cada 7 dias por cliente.
 * Modelos de Marketing (a Meta classifica assim): quem pediu para sair das campanhas não recebe.
 */

const LANGUAGE = "pt_BR";
const AUTHOR = "Loja online";
const SITE = (process.env.ECOMMERCE_SITE_URL || "https://oticasbrasil.com.br").replace(/\/+$/, "");

const TEMPLATES = {
  backInStock: {
    name: "loja_produto_disponivel",
    body: "Oi, {{1}}! Boa notícia: o {{2}} que você pediu para avisar voltou ao estoque da loja online da Óticas Brasil. Garanta o seu em {{3}} antes que acabe de novo.",
    examples: ["Maria", "Óculos de Sol Ray Ban Aviador", "https://oticasbrasil.com.br/produto/exemplo"],
  },
  abandonedCart: {
    name: "loja_sacola_abandonada",
    body: "Oi, {{1}}! Você deixou {{2}} na sua sacola da Óticas Brasil. Seus óculos ainda estão te esperando: finalize a compra em {{3}} quando quiser. Ficou alguma dúvida? É só responder esta mensagem.",
    examples: ["Maria", "Óculos de Sol Ray Ban Aviador", "https://oticasbrasil.com.br/checkout"],
  },
} as const;

let templatesCache: { at: number; list: WhatsAppTemplate[] } | null = null;
let templatesRequested = false;

/** Modelos (cache de 10 min); os que faltam vão para aprovação da Meta uma vez por processo. */
async function templates() {
  if (templatesCache && Date.now() - templatesCache.at < 10 * 60_000) return templatesCache.list;
  const list = await listTemplates();
  if (!templatesRequested) {
    templatesRequested = true;
    for (const spec of Object.values(TEMPLATES)) {
      if (list.some((item) => item.name === spec.name && item.language === LANGUAGE)) continue;
      try {
        await createTemplate({ name: spec.name, language: LANGUAGE, category: "MARKETING", body: spec.body, examples: [...spec.examples] });
        console.info(`[loja:engajamento] modelo ${spec.name} enviado para aprovação da Meta`);
      } catch (error) {
        console.error(`[loja:engajamento] falha ao criar o modelo ${spec.name}:`, error instanceof Error ? error.message : error);
      }
    }
  }
  templatesCache = { at: Date.now(), list };
  return list;
}

const approved = (list: WhatsAppTemplate[], name: string) => list.find((item) => item.name === name && item.language === LANGUAGE && item.status === "APPROVED");

/* Parâmetro de modelo da Meta: uma linha só, sem tabulação nem 4+ espaços seguidos */
const oneLine = (value: unknown, max = 300) => {
  const text = String(value ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
  return (text.length > max ? `${text.slice(0, max - 1)}…` : text) || "-";
};
const firstName = (name: unknown) => {
  const first = String(name ?? "").trim().split(/\s+/)[0] ?? "";
  return first && !/\d/.test(first) ? first.charAt(0).toUpperCase() + first.slice(1).toLowerCase() : "cliente";
};

/** Reserva o envio (uma vez por chave, inclusive entre blue/green); devolve a função que grava o resultado ou null. */
async function claim(sourceId: string) {
  const created = await prisma.commerceSyncRecord.createMany({ data: { recordType: "engagement-notify", sourceId, payload: { status: "enviando" } }, skipDuplicates: true });
  if (!created.count) return null;
  return (status: string, error?: string) => prisma.commerceSyncRecord.update({
    where: { recordType_sourceId: { recordType: "engagement-notify", sourceId } },
    data: { payload: { status, ...(error ? { error: error.slice(0, 500) } : {}), at: new Date().toISOString() } },
  });
}

async function send(contact: { id: string; phone: string }, template: WhatsAppTemplate, params: string[]) {
  const phone = chatPhone(contact.phone);
  const result = await sendTemplate(phone, template.name, template.language, params);
  const text = params.reduce((body, value, index) => body.replaceAll(`{{${index + 1}}}`, value), template.body);
  await recordDispatchInChat({ contactId: contact.id, phone, text, externalId: result.messages?.[0]?.id ?? null, authorName: AUTHOR, template: { name: template.name, language: template.language } });
}

/** Contato pelo telefone (o mais antigo); sem cadastro, cria um contato da loja online. */
async function contactForPhone(phone: string, name: string) {
  const existing = await prisma.contact.findFirst({
    where: { phone: { in: phoneVariants(phone) } },
    orderBy: { createdAt: "asc" },
    select: { id: true, phone: true, marketingOptOut: true, invalidWhatsApp: true },
  });
  if (existing) return existing;
  const sourceKey = `ecommerce-alert:${phone}`;
  try {
    return await prisma.contact.upsert({
      where: { sourceKey },
      create: { sourceKey, name: name || phone, phone, segment: "Loja online", category: "lead" },
      update: {},
      select: { id: true, phone: true, marketingOptOut: true, invalidWhatsApp: true },
    });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
    return prisma.contact.findUnique({ where: { sourceKey }, select: { id: true, phone: true, marketingOptOut: true, invalidWhatsApp: true } });
  }
}

/** stock.back_in: { alertId, name, phone, product: { name, url } }. Nunca lança erro. */
export async function notifyStockBackIn(data: Record<string, unknown>) {
  const alertId = String(data.alertId || "");
  const phone = String(data.phone || "").replace(/\D/g, "");
  const product = (data.product && typeof data.product === "object" ? data.product : {}) as Record<string, unknown>;
  if (!alertId || phone.length < 10) return;
  const save = await claim(`stock:${alertId}`).catch(() => null);
  if (!save) return;
  try {
    const contact = await contactForPhone(chatPhone(phone), oneLine(data.name, 120));
    if (!contact?.phone) return void await save("sem_telefone");
    if (contact.marketingOptOut) return void await save("descadastrado");
    if (contact.invalidWhatsApp) return void await save("numero_invalido");
    const template = approved(await templates(), TEMPLATES.backInStock.name);
    if (!template) return void await save("sem_modelo", `Modelo ${TEMPLATES.backInStock.name} ainda não aprovado na Meta.`);
    const url = /^https?:\/\//.test(String(product.url || "")) ? String(product.url) : `${SITE}${String(product.url || "/")}`;
    await send({ id: contact.id, phone: contact.phone }, template, [firstName(data.name), oneLine(product.name || "produto", 120), oneLine(url, 300)]);
    await save("enviado");
  } catch (error) {
    console.error(`[loja:engajamento] aviso de estoque ${alertId}:`, error instanceof Error ? error.message : error);
    await save("falhou", error instanceof Error ? error.message : String(error)).catch(() => undefined);
  }
}

// ---------------------------------------------------------------- Sacola abandonada

const CART_MIN_HOURS = 3;
const CART_MAX_HOURS = 24;
const CART_REPEAT_DAYS = 7;
const CART_SWEEP_MS = 10 * 60_000;
let lastCartSweep = 0;

/** Segunda a sábado, das 9h às 20h (horário de Brasília). */
function businessHours(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? -1);
  return parts.find((part) => part.type === "weekday")?.value !== "Sun" && hour >= 9 && hour < 20;
}

type CartCandidate = { customerSourceId: string; payload: Prisma.JsonValue; contactId: string; name: string | null; phone: string };

/** Lembrete de sacola abandonada (relógio do processo); as duas cores do blue/green podem rodar, a reserva evita dobro. */
export async function runAbandonedCartSweep(now = Date.now()) {
  if (now - lastCartSweep < CART_SWEEP_MS) return 0;
  lastCartSweep = now;
  if (!businessHours(new Date(now))) return 0;
  const carts = await prisma.$queryRaw<CartCandidate[]>`
    SELECT k."customerSourceId", k.payload, c.id AS "contactId", c.name, c.phone
    FROM "CommerceSyncRecord" k
    JOIN "Contact" c ON c."ecommerceCustomerId" = substring(k."customerSourceId" FROM 11)
    WHERE k."recordType" = 'cart' AND k."customerSourceId" LIKE 'ecommerce:%'
      AND k."updatedAt" <= now() - make_interval(hours => ${CART_MIN_HOURS})
      AND k."updatedAt" >= now() - make_interval(hours => ${CART_MAX_HOURS})
      AND jsonb_typeof(k.payload->'items') = 'array' AND jsonb_array_length(k.payload->'items') > 0
      AND c.phone IS NOT NULL AND c."marketingOptOut" = false AND c."invalidWhatsApp" = false
      AND NOT EXISTS (
        SELECT 1 FROM "CommerceSyncRecord" o
        WHERE o."recordType" = 'order' AND o."customerSourceId" = k."customerSourceId" AND o."updatedAt" >= k."updatedAt" - interval '1 hour'
      )
      AND NOT EXISTS (
        SELECT 1 FROM "CommerceSyncRecord" r
        WHERE r."recordType" = 'engagement-notify' AND r."sourceId" LIKE 'cart:' || k."customerSourceId" || ':%'
          AND r."updatedAt" >= now() - make_interval(days => ${CART_REPEAT_DAYS})
      )
    ORDER BY k."updatedAt"
    LIMIT 10
  `;
  if (!carts.length) return 0;
  const template = approved(await templates(), TEMPLATES.abandonedCart.name);
  if (!template) return 0;
  for (const cart of carts) {
    const payload = (cart.payload && typeof cart.payload === "object" && !Array.isArray(cart.payload) ? cart.payload : {}) as Record<string, unknown>;
    const items = Array.isArray(payload.items) ? payload.items as Record<string, unknown>[] : [];
    const save = await claim(`cart:${cart.customerSourceId}:${String(payload.updatedAt || "")}`).catch(() => null);
    if (!save) continue;
    try {
      const first = oneLine(items[0]?.name || "seus óculos", 120);
      const what = items.length > 1 ? `${first} e mais ${items.length - 1} ${items.length === 2 ? "item" : "itens"}` : first;
      await send({ id: cart.contactId, phone: cart.phone }, template, [firstName(cart.name), oneLine(what, 200), `${SITE}/checkout`]);
      await save("enviado");
    } catch (error) {
      console.error(`[loja:engajamento] sacola ${cart.customerSourceId}:`, error instanceof Error ? error.message : error);
      await save("falhou", error instanceof Error ? error.message : String(error)).catch(() => undefined);
    }
  }
  return carts.length;
}
