import { prisma } from "@/lib/prisma";
import { requireReferrals } from "@/lib/referrals/api";

/** Busca rápida de cliente indicador: nome, telefone ou CPF (só dígitos). */
export async function GET(request: Request) {
  const guard = await requireReferrals();
  if (guard.response) return guard.response;
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim();
  if (q.length < 2) return Response.json({ data: [] });
  const digits = q.replace(/\D/g, "");
  const byDigits = /^[\d\s()+.\-]+$/.test(q) && digits.length >= 4;
  const contacts = await prisma.contact.findMany({
    where: byDigits
      ? { OR: [{ phoneDigits: { contains: digits.startsWith("55") && digits.length >= 12 ? digits.slice(2) : digits } }, { cpfDigits: { startsWith: digits } }] }
      : { name: { contains: q, mode: "insensitive" } },
    orderBy: [{ purchases: "desc" }, { name: "asc" }],
    take: 15,
    select: { id: true, name: true, phone: true, cpf: true, store: true, purchases: true, marketingOptOut: true },
  });
  return Response.json({ data: contacts });
}
