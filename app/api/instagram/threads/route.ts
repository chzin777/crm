import { requireModule } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  const { response } = await requireModule("instagram");
  if (response) return response;
  const query = new URL(request.url).searchParams.get("q")?.trim().replace(/^@/, "") ?? "";
  const threads = await prisma.instagramThread.findMany({
    where: query ? { OR: [{ username: { contains: query, mode: "insensitive" } }, { name: { contains: query, mode: "insensitive" } }] } : undefined,
    orderBy: { lastMessageAt: "desc" },
    take: 100,
  });
  return Response.json({ data: threads });
}
