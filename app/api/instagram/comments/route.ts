import type { Prisma } from "@/generated/prisma/client";
import { requireModule } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";

const PAGE_SIZE = 30;
const FILTERS: Record<"pending" | "all" | "hidden", Prisma.InstagramCommentWhereInput> = { pending: { handledAt: null, hidden: false }, all: {}, hidden: { hidden: true } };

export async function GET(request: Request) {
  const { response } = await requireModule("instagram");
  if (response) return response;
  const search = new URL(request.url).searchParams;
  const page = Math.max(1, Math.trunc(Number(search.get("page"))) || 1);
  const requested = search.get("filter");
  const filter = requested === "all" || requested === "hidden" ? requested : "pending";
  const mediaId = search.get("post");
  const term = (search.get("q") ?? "").trim().replace(/^@/, "").slice(0, 80);
  // Post e busca valem para os três filtros: os contadores das abas mostram o mesmo recorte da lista.
  const base: Prisma.InstagramCommentWhereInput = {
    ...(mediaId ? { mediaId } : {}),
    ...(term ? { OR: [{ text: { contains: term, mode: "insensitive" } }, { username: { contains: term, mode: "insensitive" } }] } : {}),
  };
  const count = (key: keyof typeof FILTERS) => prisma.instagramComment.count({ where: { AND: [base, FILTERS[key]] } });
  const [pending, all, hidden, comments] = await Promise.all([
    count("pending"), count("all"), count("hidden"),
    prisma.instagramComment.findMany({ where: { AND: [base, FILTERS[filter]] }, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
  ]);
  const counts = { pending, all, hidden };
  const parentIds = [...new Set(comments.flatMap((comment) => (comment.parentId ? [comment.parentId] : [])))];
  const [media, parents] = await Promise.all([
    prisma.instagramMedia.findMany({ where: { id: { in: [...new Set(comments.map((comment) => comment.mediaId))] } } }),
    prisma.instagramComment.findMany({ where: { id: { in: parentIds } }, select: { id: true, username: true, text: true } }),
  ]);
  const byId = new Map(media.map((item) => [item.id, item]));
  const parentOf = new Map(parents.map((item) => [item.id, item]));
  return Response.json({ data: { total: counts[filter], counts, pageSize: PAGE_SIZE, items: comments.map((comment) => ({ ...comment, media: byId.get(comment.mediaId) ?? null, parent: comment.parentId ? parentOf.get(comment.parentId) ?? null : null })) } });
}
