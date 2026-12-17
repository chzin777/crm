import { prisma } from "@/lib/prisma";
import { requireReferrals } from "@/lib/referrals/api";
import { SITE_REFERRAL_STATUSES, siteStatusNow } from "@/lib/referrals/ecommerce";
import type { Prisma } from "@/generated/prisma/client";

const PAGE_SIZE = 25;

/** Indicações feitas na loja virtual: totais, busca (nome, código ou cupom) e situação. */
export async function GET(request: Request) {
  const guard = await requireReferrals();
  if (guard.response) return guard.response;
  const params = new URL(request.url).searchParams;
  const status = params.get("status") || "";
  const q = (params.get("q") ?? "").trim();
  const page = Math.max(1, Number(params.get("page")) || 1);
  const now = new Date();
  const filters: Prisma.EcommerceReferralWhereInput[] = [];
  if (status === "expired") filters.push({ OR: [{ status: "expired" }, { status: "released", rewardExpiresAt: { lt: now } }] });
  else if (status === "released") filters.push({ status, OR: [{ rewardExpiresAt: null }, { rewardExpiresAt: { gte: now } }] });
  else if ((SITE_REFERRAL_STATUSES as readonly string[]).includes(status)) filters.push({ status });
  if (q) {
    filters.push({ OR: [
      { referrerName: { contains: q, mode: "insensitive" } },
      { referredName: { contains: q, mode: "insensitive" } },
      { code: { equals: q, mode: "insensitive" } },
      { rewardCode: { equals: q, mode: "insensitive" } },
    ] });
  }
  const where = { AND: filters };
  const paid = { status: { not: "canceled" }, paidAt: { not: null } };
  const [total, rows, orders, sold, credits] = await Promise.all([
    prisma.ecommerceReferral.count({ where }),
    prisma.ecommerceReferral.findMany({ where, orderBy: { orderedAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    prisma.ecommerceReferral.count({ where: { status: { not: "canceled" } } }),
    prisma.ecommerceReferral.aggregate({ where: paid, _sum: { total: true, discount: true } }),
    prisma.ecommerceReferral.aggregate({ where: { status: { not: "canceled" }, rewardReleasedAt: { not: null } }, _sum: { rewardAmount: true } }),
  ]);
  return Response.json({
    data: {
      total, page, pageSize: PAGE_SIZE,
      totals: { orders, sold: Number(sold._sum.total ?? 0), discounts: Number(sold._sum.discount ?? 0), credits: Number(credits._sum.rewardAmount ?? 0) },
      items: rows.map((row) => ({
        orderId: row.orderId, code: row.code, status: siteStatusNow(row.status, row.rewardExpiresAt, now),
        referrerName: row.referrerName, referredName: row.referredName, products: row.products,
        total: Number(row.total), discount: Number(row.discount), rewardAmount: Number(row.rewardAmount),
        rewardCode: row.rewardCode, rewardExpiresAt: row.rewardExpiresAt, orderedAt: row.orderedAt,
      })),
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
