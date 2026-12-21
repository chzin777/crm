import { requireModule } from "@/lib/api-auth";
import { instagramFailure, sendDirect } from "@/lib/instagram/server";
import { prisma } from "@/lib/prisma";

type Context = { params: Promise<{ id: string }> };

/** Últimas mensagens da conversa. */
export async function GET(_request: Request, { params }: Context) {
  const { response } = await requireModule("instagram");
  if (response) return response;
  const { id } = await params;
  const messages = await prisma.instagramMessage.findMany({ where: { threadId: id }, orderBy: { createdAt: "desc" }, take: 200 });
  return Response.json({ data: messages.reverse() });
}

export async function POST(request: Request, { params }: Context) {
  const { user, response } = await requireModule("instagram");
  if (response) return response;
  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as { text?: unknown };
  try {
    await sendDirect(id, typeof body.text === "string" ? body.text : "", user.name);
    return Response.json({ data: { ok: true } });
  } catch (error) {
    return instagramFailure(error);
  }
}
