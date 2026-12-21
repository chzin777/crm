import { requireModule } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";

const PAGE_SIZE = 30;

export async function GET(request: Request) {
  const { response } = await requireModule("instagram");
  if (response) return response;
  const search = new URL(request.url).searchParams;
  const page = Math.max(1, Math.trunc(Number(search.get("page"))) || 1);
  const filter = search.get("filter");
  const where = filter === "all" ? {} : filter === "hidden" ? { hidden: true } : { handledAt: null, hidden: false };
  const [total, comments] = await Promise.all([
    prisma.instagramComment.count({ where }),
    prisma.instagramComment.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
  ]);
  const media = await prisma.instagramMedia.findMany({ where: { id: { in: [...new Set(comments.map((comment) => comment.mediaId))] } } });
  const byId = new Map(media.map((item) => [item.id, item]));
  return Response.json({ data: { total, pageSize: PAGE_SIZE, items: comments.map((comment) => ({ ...comment, media: byId.get(comment.mediaId) ?? null })) } });
}
