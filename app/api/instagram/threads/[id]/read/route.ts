import { requireModule } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";

/** Marca a conversa como lida. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { response } = await requireModule("instagram");
  if (response) return response;
  const { id } = await params;
  await prisma.instagramThread.updateMany({ where: { id }, data: { unread: 0 } });
  return Response.json({ data: { ok: true } });
}
