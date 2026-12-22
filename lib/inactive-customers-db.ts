import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { cached } from "@/lib/cache";
import type { InactiveCustomer } from "@/lib/inactive-customers";
import { prisma } from "@/lib/prisma";
import { storeNameForErpCode } from "@/lib/stores";

/** Última compra antes de `cutoff`, nas lojas informadas (códigos do ERP sem zero à esquerda). */
export function inactiveCustomersQuery(stores: string[], cutoff: string): Prisma.Sql {
  return Prisma.sql`
    WITH people AS (
      SELECT c.id, c."sourceKey", c.name, c.phone, c.city, c."marketingOptOut", NULLIF(ltrim(trim(c.store), '0'), '') AS store,
        CASE WHEN c."cpfDigits" ~ '^[0-9]{11}$' AND c."cpfDigits" <> repeat(left(c."cpfDigits", 1), 11) THEN 'cpf:' || c."cpfDigits" ELSE c.id END AS person,
        CASE WHEN c."lastPurchaseDate" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN left(c."lastPurchaseDate", 10)
          WHEN c."lastPurchaseDate" ~ '^[0-9]{2}/[0-9]{2}/[0-9]{4}' THEN substr(c."lastPurchaseDate", 7, 4) || '-' || substr(c."lastPurchaseDate", 4, 2) || '-' || left(c."lastPurchaseDate", 2) END AS last
      FROM "Contact" c
    ),
    inactive AS (
      SELECT person, max(last) AS last, bool_or("marketingOptOut") AS opt_out FROM people GROUP BY person HAVING max(last) < ${cutoff}
    ),
    last_sale AS (
      SELECT DISTINCT ON (p.person) p.person, NULLIF(ltrim(trim(v.store), '0'), '') AS store
      FROM inactive i JOIN people p ON p.person = i.person JOIN "VmsetSale" v ON v."sourceKey" = p."sourceKey"
      WHERE v.type = 'Venda' AND v."orderDate" IS NOT NULL
      ORDER BY p.person, v."orderDate" DESC, v.key
    ),
    record AS (
      SELECT DISTINCT ON (p.person) p.person, p.name, p.phone, p.city, p.store
      FROM inactive i JOIN people p ON p.person = i.person
      ORDER BY p.person, (COALESCE(p.phone, '') <> '') DESC, p.last DESC NULLS LAST, p.id
    )
    SELECT COALESCE(s.store, r.store) AS store, r.name, r.phone, r.city, i.last AS "lastPurchase", i.opt_out AS "optOut"
    FROM inactive i JOIN record r ON r.person = i.person LEFT JOIN last_sale s ON s.person = i.person
    WHERE COALESCE(s.store, r.store) = ANY(${stores}::text[])
    ORDER BY i.last DESC, r.name`;
}

export const loadInactiveCustomers = (stores: string[], cutoff: string) => prisma.$queryRaw<InactiveCustomer[]>(inactiveCustomersQuery(stores, cutoff));

/** Lojas com venda no espelho do VMSet: código do ERP e nome cadastrado. */
export const salesStoreOptions = () => cached("inactive-customers:stores", 3600, async () => {
  const [codes, stores] = await Promise.all([
    prisma.$queryRaw<{ code: string }[]>`SELECT DISTINCT ltrim(trim(store), '0') AS code FROM "VmsetSale" WHERE ltrim(trim(store), '0') <> ''`,
    prisma.store.findMany({ select: { number: true, name: true } }),
  ]);
  return codes
    .map(({ code }) => ({ code, name: storeNameForErpCode(stores, code) }))
    .sort((a, b) => a.code.localeCompare(b.code, "pt-BR", { numeric: true }));
});
