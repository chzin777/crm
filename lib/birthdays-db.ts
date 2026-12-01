import "server-only";
import { prisma } from "@/lib/prisma";
import { cached } from "@/lib/cache";
import { brDay } from "@/lib/br-time";
import { matchesBirthday, type BirthParts } from "@/lib/birthday";
import { blockedDigitVariants } from "@/lib/chat/blocked";
import { BIRTHDAY_COOLDOWN_DAYS, BIRTHDAY_DISPATCH_PREFIX, toBirthdayRow, type BirthdayContact, type BirthdayRow } from "@/lib/birthdays";

/** Hoje no fuso de Brasília, em partes. */
export function brTodayParts(): BirthParts {
  const [year, month, day] = brDay().split("-").map(Number);
  return { year, month, day };
}

/**
 * Contatos que fazem aniversário na semana ou no mês de hoje. A data é texto em formatos variados: a regra roda sobre
 * os ~28 mil textos distintos (lib/birthday.ts) e o banco só compara igualdade. Cache curto (dados do dia).
 */
async function birthdayContacts(today: BirthParts): Promise<BirthdayContact[]> {
  const key = `aniversariantes:contatos:${today.year}-${today.month}-${today.day}`;
  return cached(key, 300, async () => {
    const texts = (await prisma.$queryRaw<{ b: string }[]>`SELECT DISTINCT "birthDate" AS b FROM "Contact" WHERE "birthDate" <> ''`).map((row) => row.b);
    const matching = texts.filter((value) => matchesBirthday(value, "this_month", today) || matchesBirthday(value, "this_week", today));
    if (!matching.length) return [];
    return prisma.$queryRaw<BirthdayContact[]>`
      SELECT id, name, phone, store, "birthDate", "marketingOptOut", "invalidWhatsApp"
      FROM "Contact" WHERE "birthDate" = ANY(${matching}::text[])`;
  });
}

/**
 * Último envio de aniversário por contato nos últimos dias da trava: lotes de envio (bulk-job:*) cujo nome começa
 * com "Aniversariantes", itens na fila, enviando ou enviados (falha não conta).
 */
export async function recentBirthdaySends(contactIds?: string[]): Promise<Map<string, string>> {
  const since = new Date(Date.now() - BIRTHDAY_COOLDOWN_DAYS * 86_400_000).toISOString();
  const rows = await prisma.$queryRaw<{ contactId: string; at: string }[]>`
    SELECT item->>'contactId' AS "contactId", max(job.value->>'createdAt') AS at
    FROM "CrmWorkspaceData" job, jsonb_array_elements(job.value->'items') item
    WHERE job.key LIKE 'bulk-job:%'
      AND job.value->>'stageName' LIKE ${`${BIRTHDAY_DISPATCH_PREFIX}%`}
      AND job.value->>'createdAt' >= ${since}
      AND item->>'status' IN ('PENDING', 'SENDING', 'SENT')
    GROUP BY 1`;
  const wanted = contactIds ? new Set(contactIds) : null;
  return new Map(rows.filter((row) => row.contactId && (!wanted || wanted.has(row.contactId))).map((row) => [row.contactId, row.at]));
}

const isBlocked = (phone: string | null, blocked: Map<string, string>) => {
  const digits = (phone ?? "").replace(/\D/g, "");
  return !!digits && blocked.has(digits);
};

/** Linhas da página (semana + mês de hoje) com a situação de envio de cada contato. */
export async function birthdayRows(today: BirthParts = brTodayParts()): Promise<BirthdayRow[]> {
  const [contacts, blocked, sent] = await Promise.all([birthdayContacts(today), blockedDigitVariants(), recentBirthdaySends()]);
  return contacts.flatMap((contact) => {
    const row = toBirthdayRow(contact, today, { blocked: isBlocked(contact.phone, blocked), sentAt: sent.get(contact.id) ?? null });
    return row ? [row] : [];
  });
}

/** Trava no servidor: dos ids pedidos, só os que ainda podem receber (número bloqueado ou já parabenizado ficam de fora). */
export async function birthdayEligibleIds(contactIds: string[]) {
  const [blocked, sent, contacts] = await Promise.all([
    blockedDigitVariants(),
    recentBirthdaySends(contactIds),
    prisma.contact.findMany({ where: { id: { in: contactIds } }, select: { id: true, phone: true } }),
  ]);
  return contacts.filter((contact) => !isBlocked(contact.phone, blocked) && !sent.has(contact.id)).map((contact) => contact.id);
}
