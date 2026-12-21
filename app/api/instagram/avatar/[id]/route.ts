import { requireChatActor, scopeWhere } from "@/lib/chat/access";
import { INSTAGRAM_PREFIX } from "@/lib/chat/phone";
import { profilePicture } from "@/lib/instagram/server";
import { prisma } from "@/lib/prisma";

/** Foto de perfil de quem mandou direct: endereço atual da Meta (ele vence), aberto direto pelo navegador. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { actor, response } = await requireChatActor(undefined, ["instagram"]);
  if (response) return response;
  const { id } = await params;
  const missing = () => new Response(null, { status: 404, headers: { "Cache-Control": "private, max-age=600" } });
  if (!/^\d{5,30}$/.test(id)) return missing();
  const visible = await prisma.chatConversation.findFirst({ where: { AND: [{ phone: `${INSTAGRAM_PREFIX}${id}` }, scopeWhere(actor)] }, select: { id: true } });
  const url = visible && (await profilePicture(id));
  if (!url) return missing();
  return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "private, max-age=3600" } });
}
