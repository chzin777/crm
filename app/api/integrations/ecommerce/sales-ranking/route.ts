import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";

/**
 * Óculos e armações vendidos nas lojas nos últimos 90 dias, para a vitrine "Mais Vendidos" da loja online.
 * Chamada servidor a servidor, protegida por INTEGRATION_SHARED_SECRET. Só produto e quantidade: nada de cliente ou valor.
 * POST {} → { sales: [{ code, description, brand, quantity }] }
 */

const DAYS = 90;
const MAX_ROWS = 8000;

function authorized(request: Request) {
  const secret = process.env.INTEGRATION_SHARED_SECRET;
  const token = (request.headers.get("authorization") || "").match(/^Bearer (.+)$/i)?.[1];
  if (!secret || !token) return false;
  const received = Buffer.from(token);
  const expected = Buffer.from(secret);
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export async function POST(request: Request) {
  if (!authorized(request)) return Response.json({ error: "Não autorizado." }, { status: 401 });
  const sales = await prisma.$queryRaw<{ code: string; description: string; brand: string | null; quantity: number }[]>`
    SELECT btrim("productCode") AS code, max(btrim("description")) AS description, max("brand") AS brand, sum("quantity")::float8 AS quantity
    FROM "VmsetSale"
    WHERE "type" = 'Venda' AND "amount" > 0 AND "category" IN ('ARMACAO', 'OCULOS SOLAR') AND NULLIF(btrim("productCode"), '') IS NOT NULL
      AND "orderDate" >= (now() AT TIME ZONE 'America/Sao_Paulo')::date - ${DAYS}::int
    GROUP BY 1
    ORDER BY 4 DESC
    LIMIT ${MAX_ROWS}
  `;
  return Response.json({ sales });
}
