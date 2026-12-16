import { timingSafeEqual } from "node:crypto";
import { loadMarketPrice } from "@/lib/ai/market-price-db";

/**
 * Preço de um produto em outras lojas da internet, para o preço sugerido no painel da loja online.
 * Chamada servidor a servidor, protegida por INTEGRATION_SHARED_SECRET. Uma pesquisa por produto por dia.
 * quick = uma pesquisa só, mais barata (relatório semanal com todos os produtos).
 * POST { code, name, brand?, quick? } → { market: { offers, checkedAt } | null }  (null = a pesquisa falhou)
 */

function authorized(request: Request) {
  const secret = process.env.INTEGRATION_SHARED_SECRET;
  const token = (request.headers.get("authorization") || "").match(/^Bearer (.+)$/i)?.[1];
  if (!secret || !token) return false;
  const received = Buffer.from(token);
  const expected = Buffer.from(secret);
  return received.length === expected.length && timingSafeEqual(received, expected);
}

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

export async function POST(request: Request) {
  if (!authorized(request)) return Response.json({ error: "Não autorizado." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const code = text(body?.code, 64);
  const name = text(body?.name, 160);
  if (!code || !name) return Response.json({ error: "Informe o código e o nome do produto." }, { status: 400 });
  return Response.json({ market: await loadMarketPrice({ code, name, brand: text(body?.brand, 60), quick: body?.quick === true }) });
}
