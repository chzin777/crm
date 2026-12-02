import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/api-auth";
import { startOfBrazilDay } from "@/lib/chat/format";
import { failureGroup, failureNote } from "@/lib/nps-failures";
import { isNpsSegment, segmentOf, segmentWhere, type NpsSegmentId } from "@/lib/nps-segments";

const DAY_MS = 86_400_000;
const LIMIT = 1000;

// Mesmo período do painel de NPS (/api/nps/whatsapp), para as contagens baterem.
function periodStart(period: string | null) {
  if (period === "today") return startOfBrazilDay();
  return new Date(Date.now() - (period === "7d" ? 7 : period === "90d" ? 90 : 30) * DAY_MS);
}

/**
 * Envios de NPS que falharam no período (e no recorte), de um motivo (?key= do agrupamento) ou de todos:
 * número, cliente/lead, data da tentativa, tipo de pesquisa e o detalhe da falha (9º dígito testado).
 */
export async function GET(request: Request) {
  const guard = await requireModule("nps");
  if (guard.response) return guard.response;
  const params = new URL(request.url).searchParams;
  const segment: NpsSegmentId | null = isNpsSegment(params.get("segment")) ? (params.get("segment") as NpsSegmentId) : null;
  const key = params.get("key")?.trim() || null;
  try {
    const rows = await prisma.npsDispatch.findMany({
      where: { createdAt: { gte: periodStart(params.get("period")) }, status: "failed", ...(segment ? segmentWhere(segment) : {}) },
      orderBy: { createdAt: "desc" },
      select: { id: true, contactId: true, phone: true, surveyType: true, source: true, failureReason: true, createdAt: true, failedAt: true },
    });
    const matching = rows.filter((row) => !key || failureGroup(row.failureReason).key === key);
    const contactIds = [...new Set(matching.map((row) => row.contactId).filter((id): id is string => Boolean(id)))];
    const contacts = contactIds.length
      ? await prisma.contact.findMany({ where: { id: { in: contactIds } }, select: { id: true, name: true, purchases: true, ecommercePurchases: true } })
      : [];
    const byId = new Map(contacts.map((contact) => [contact.id, contact]));
    const items = matching.slice(0, LIMIT).map((row) => {
      const contact = row.contactId ? byId.get(row.contactId) : undefined;
      const group = failureGroup(row.failureReason);
      return {
        id: row.id,
        phone: row.phone,
        contactId: row.contactId,
        name: contact?.name ?? null,
        customerKind: contact ? ((contact.purchases ?? 0) > 0 || (contact.ecommercePurchases ?? 0) > 0 ? "cliente" : "lead") : null,
        at: (row.failedAt ?? row.createdAt).toISOString(),
        segment: segmentOf(row),
        reason: group.title,
        code: group.code,
        ...failureNote(row.failureReason),
      };
    });
    const group = key ? (matching[0] ? failureGroup(matching[0].failureReason) : null) : null;
    return Response.json({ data: { total: matching.length, group, items } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[nps/failures] falha ao listar envios com falha:", error);
    return Response.json({ error: "Não foi possível carregar os números com falha." }, { status: 500 });
  }
}
