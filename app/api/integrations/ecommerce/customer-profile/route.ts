import { timingSafeEqual } from "node:crypto";
import { loadEcommerceProfile } from "@/lib/ecommerce-profile";

/**
 * Perfil do cliente para o painel da loja online (tela Avisos de produtos): recorrência no VMSet e situação do crediário.
 * Chamada servidor a servidor, protegida por INTEGRATION_SHARED_SECRET; a loja só repassa a quem tem a área de clientes.
 * Valores em aberto não saem daqui: ficam no Financeiro do CRM, com a permissão própria.
 * POST { cpf?, email?, phone?, customerId? }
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
  const profile = await loadEcommerceProfile({
    cpf: text(body?.cpf, 20).replace(/\D/g, ""),
    email: text(body?.email, 254).toLowerCase(),
    phone: text(body?.phone, 24).replace(/\D/g, ""),
    customerId: text(body?.customerId, 64),
  });
  return Response.json({ profile });
}
