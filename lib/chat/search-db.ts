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
    const parts: Prisma.Sql[] = [
      Prisma.sql`translate(lower(c.name), ${SQL_ACCENTED}, ${SQL_PLAIN}) LIKE ${`%${likeEscape(token.text)}%`}`,
    ];
    for (const phone of token.phones) parts.push(Prisma.sql`cc.phone LIKE ${`%${phone}%`}`);
    if (token.order) {
      parts.push(Prisma.sql`c."sourceKey" IN (SELECT s."sourceKey" FROM "VmsetSale" s WHERE s."orderNumber" = ${token.order} AND s."sourceKey" IS NOT NULL)`);
    }
    return Prisma.sql`(${Prisma.join(parts, " OR ")})`;
  });
  const rows = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT cc.id
    FROM "ChatConversation" cc
    -- Só os contatos que têm conversa, pela chave (OFFSET 0 impede o hash join que varreria os 350 mil contatos).
    CROSS JOIN LATERAL (SELECT ct.name, ct."sourceKey" FROM "Contact" ct WHERE ct.id = cc."contactId" OFFSET 0) c
    WHERE ${Prisma.join(conditions, " AND ")}
    ORDER BY cc."lastMessageAt" DESC NULLS LAST
    LIMIT ${MAX_MATCHES}
  `);
  return rows.map((row) => row.id);
}
