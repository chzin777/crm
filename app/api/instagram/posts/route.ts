import { requireModule } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";

const MAX_POSTS = 60;

/** Posts com comentários, os de pendentes primeiro: coluna da aba Comentários. */
export async function GET() {
  const { response } = await requireModule("instagram");
  if (response) return response;
  const [totals, pending] = await Promise.all([
    prisma.instagramComment.groupBy({ by: ["mediaId"], _count: { _all: true }, _max: { createdAt: true } }),
    prisma.instagramComment.groupBy({ by: ["mediaId"], where: { handledAt: null, hidden: false }, _count: { _all: true } }),
  ]);
  const pendingOf = new Map(pending.map((row) => [row.mediaId, row._count._all]));
  const rows = totals
    .map((row) => ({ id: row.mediaId, total: row._count._all, pending: pendingOf.get(row.mediaId) ?? 0, lastCommentAt: row._max.createdAt }))
    .sort((a, b) => Number(b.pending > 0) - Number(a.pending > 0) || (b.lastCommentAt?.getTime() ?? 0) - (a.lastCommentAt?.getTime() ?? 0))
    .slice(0, MAX_POSTS);
  const media = await prisma.instagramMedia.findMany({ where: { id: { in: rows.map((row) => row.id) } } });
  const byId = new Map(media.map((item) => [item.id, item]));
  return Response.json({ data: rows.map((row) => {
    const post = byId.get(row.id);
    return { ...row, caption: post?.caption ?? "", permalink: post?.permalink ?? null, imageUrl: post?.imageUrl ?? null, createdAt: post?.createdAt ?? null };
  }) });
}
