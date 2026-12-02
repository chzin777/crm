import { prisma } from "@/lib/prisma";
import { requireReferrals } from "@/lib/referrals/api";
import { benefitOf, contactNames } from "@/lib/referrals/server";
import { REFERRAL_STATUSES, phoneKey } from "@/lib/referrals/shared";
import type { Prisma } from "@/generated/prisma/client";

const PAGE_SIZE = 25;

/** Painel de indicações: filtros por campanha, etapa e busca (indicador, indicado, telefone ou código de prêmio). */
export async function GET(request: Request) {
  const guard = await requireReferrals();
  if (guard.response) return guard.response;
  const url = new URL(request.url);
  const campaignId = url.searchParams.get("campaignId") || undefined;
  const status = url.searchParams.get("status") || "";
  const q = (url.searchParams.get("q") ?? "").trim();
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  const where: Prisma.ReferralWhereInput = { campaignId };
  if (status === "pendentes") where.status = "PREMIO_LIBERADO";
  else if ((REFERRAL_STATUSES as readonly string[]).includes(status)) where.status = status;
  if (q) {
    const digits = phoneKey(q);
    const contacts = await prisma.contact.findMany({ where: { name: { contains: q, mode: "insensitive" } }, select: { id: true }, take: 200 });
    const ids = contacts.map((row) => row.id);
    where.OR = [
      { referredName: { contains: q, mode: "insensitive" } },
      { referrerRewardCode: { equals: q.toUpperCase() } },
      { referredRewardCode: { equals: q.toUpperCase() } },
      { code: { code: { equals: q.toUpperCase() } } },
      ...(digits.length >= 4 ? [{ referredPhone: { contains: digits } }] : []),
      ...(ids.length ? [{ referrerContactId: { in: ids } }, { referredContactId: { in: ids } }] : []),
    ];
  }
  const [total, rows] = await Promise.all([
    prisma.referral.count({ where }),
    prisma.referral.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, include: { campaign: true, code: { select: { code: true } } } }),
  ]);
  const names = await contactNames(rows.flatMap((row) => [row.referrerContactId, row.referredContactId]));
  return Response.json({
    data: {
      total, page, pageSize: PAGE_SIZE,
      items: rows.map(({ campaign, code, ...row }) => ({
        ...row,
        orderAmount: row.orderAmount === null ? null : Number(row.orderAmount),
        code: code.code,
        campaignName: campaign.name,
        referrer: names.get(row.referrerContactId) ?? null,
        referred: row.referredContactId ? names.get(row.referredContactId) ?? null : null,
        referrerPrize: benefitOf(campaign, "referrer"),
        referredPrize: benefitOf(campaign, "referred"),
        autoRelease: campaign.autoRelease,
      })),
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
