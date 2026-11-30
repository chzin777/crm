import { requireModule } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { billingErrorResponse } from "@/lib/billing/api";
import { DISPATCH_STATUS_LABEL } from "@/lib/billing/rules";

const PAGE = 50;

/** Auditoria dos envios de cobrança, com filtros por status, campanha, chamada e busca. */
export async function GET(request: Request) {
  const guard = await requireModule("financeiro");
  if (guard.response) return guard.response;
  try {
    const url = new URL(request.url);
    const status = url.searchParams.get("status") ?? "";
    const campaignId = url.searchParams.get("campaign") ?? "";
    const call = Number(url.searchParams.get("call"));
    const search = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
    const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
    const digits = search.replace(/\D/g, "");
    const base = {
      ...(campaignId ? { campaignId } : {}),
      ...(call === 1 || call === 2 ? { callNumber: call } : {}),
      ...(search ? { OR: [{ customerName: { contains: search, mode: "insensitive" as const } }, ...(digits.length >= 3 ? [{ cpf: { contains: digits } }, { phone: { contains: digits } }] : [])] } : {}),
    };
    const where = { ...base, ...(status && status in DISPATCH_STATUS_LABEL ? { status } : {}) };
    const [total, rows, counts, campaigns] = await Promise.all([
      prisma.billingDispatch.count({ where }),
      prisma.billingDispatch.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE, include: { campaign: { select: { name: true } } } }),
      prisma.billingDispatch.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
      prisma.billingCampaign.findMany({ orderBy: { createdAt: "desc" }, take: 100, select: { id: true, name: true } }),
    ]);
    return Response.json({
      total, page, pageSize: PAGE, campaigns,
      counts: Object.fromEntries(counts.map((row) => [row.status, row._count._all])),
      items: rows.map((row) => ({
        id: row.id, campaign: row.campaign.name, campaignId: row.campaignId, callNumber: row.callNumber, customerName: row.customerName, cpf: row.cpf,
        phone: row.phone ?? row.rawPhone, store: row.storeName, amount: row.amount, titleRefs: row.titleRefs, status: row.status, reason: row.reason,
        createdAt: row.createdAt, sentAt: row.sentAt, deliveredAt: row.deliveredAt, readAt: row.readAt, failedAt: row.failedAt,
      })),
    });
  } catch (error) {
    return billingErrorResponse(error, "logs");
  }
}
