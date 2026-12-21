import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { parseSearch, SQL_ACCENTED, SQL_PLAIN } from "./search";

/** Teto de conversas achadas por nome/telefone/OS (as mais recentes); a paginação corre sobre elas. */
const MAX_MATCHES = 3000;

const likeEscape = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`);

/**
 * Conversas cujo cliente bate com TODOS os tokens no nome (sem acento/maiúscula), no telefone (com ou sem 55/9º
 * dígito, inteiro ou só o final) ou no número da OS do VMSet. Consulta o banco inteiro, sem depender da página.
 */
export async function conversationIdsMatching(search: string): Promise<string[]> {
  const tokens = parseSearch(search);
  if (!tokens.length) return [];
  const conditions = tokens.map((token) => {
    const like = `%${likeEscape(token.text)}%`;
    const parts: Prisma.Sql[] = [
      // Nome da conversa (WhatsApp/cadastro) ou, se ela não tem CPF, o nome do cliente do ERP com o mesmo telefone.
      Prisma.sql`translate(lower(c.name), ${SQL_ACCENTED}, ${SQL_PLAIN}) LIKE ${like}`,
      Prisma.sql`translate(lower(COALESCE(c.erp_name, '')), ${SQL_ACCENTED}, ${SQL_PLAIN}) LIKE ${like}`,
    ];
    parts.push(Prisma.sql`lower(COALESCE(cc."channelHandle", '')) LIKE ${like}`);
    for (const phone of token.phones) parts.push(Prisma.sql`cc.phone LIKE ${`%${phone}%`}`);
    if (token.cpf) parts.push(Prisma.sql`COALESCE(c."cpfDigits", c.erp_cpf) LIKE ${`%${token.cpf}%`}`);
    if (token.order) {
      parts.push(Prisma.sql`c."sourceKey" IN (SELECT s."sourceKey" FROM "VmsetSale" s WHERE s."orderNumber" = ${token.order} AND s."sourceKey" IS NOT NULL)`);
    }
    return Prisma.sql`(${Prisma.join(parts, " OR ")})`;
  });
  const rows = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT cc.id
    FROM "ChatConversation" cc
    -- Só os contatos que têm conversa, pela chave (OFFSET 0 impede o hash join que varreria os 350 mil contatos).
    -- Conversa sem CPF no contato: o cadastro do ERP pelo telefone (sem o 55) empresta nome e CPF à busca.
    CROSS JOIN LATERAL (
      SELECT ct.name, ct."sourceKey", ct."cpfDigits", erp.name AS erp_name, erp."cpfDigits" AS erp_cpf
      FROM "Contact" ct
      LEFT JOIN LATERAL (
        SELECT x.name, x."cpfDigits" FROM "Contact" x
        WHERE ct."cpfDigits" IS NULL AND x."phoneDigits" = substr(cc.phone, 3) AND x."cpfDigits" IS NOT NULL
        LIMIT 1
      ) erp ON true
      WHERE ct.id = cc."contactId"
      OFFSET 0
    ) c
    WHERE ${Prisma.join(conditions, " AND ")}
    ORDER BY cc."lastMessageAt" DESC NULLS LAST
    LIMIT ${MAX_MATCHES}
  `);
  return rows.map((row) => row.id);
}

/** Conversas em que TODOS os termos aparecem no assunto, numa etiqueta ou no texto de alguma mensagem (índice de trigramas em ChatMessage.text). */
async function conversationIdsByText(search: string): Promise<string[]> {
  const tokens = search.split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  const conditions = tokens.map((token) => {
    const like = `%${likeEscape(token)}%`;
    return Prisma.sql`(cc.subject ILIKE ${like} OR ${token} = ANY(cc.tags)
      OR cc.id IN (SELECT m."conversationId" FROM "ChatMessage" m WHERE m.internal = false AND m.text ILIKE ${like}))`;
  });
  const rows = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT cc.id FROM "ChatConversation" cc
    WHERE ${Prisma.join(conditions, " AND ")}
    ORDER BY cc."lastMessageAt" DESC NULLS LAST
    LIMIT ${MAX_MATCHES}
  `);
  return rows.map((row) => row.id);
}

/** Busca do /chat resolvida uma vez só: a lista e os contadores das abas filtram por estes ids, sem reler as mensagens. */
export async function searchConversationIds(search: string): Promise<string[]> {
  const [byCustomer, byText] = await Promise.all([conversationIdsMatching(search), conversationIdsByText(search)]);
  return [...new Set([...byCustomer, ...byText])];
}
