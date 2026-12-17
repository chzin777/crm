import { getUserAccess, requireApiSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { RELEASE, releaseItemsFor } from "@/lib/release-notes";

const seenKey = (userId: string) => `release-notes:${userId}`;
const unauthorized = () => Response.json({ error: "Não autenticado." }, { status: 401 });

/** Novidades ainda não vistas pelo usuário logado (lista vazia = nada a mostrar). */
export async function GET() {
  const user = await requireApiSession();
  if (!user) return unauthorized();
  const [seen, access] = await Promise.all([prisma.crmWorkspaceData.findUnique({ where: { key: seenKey(user.id) }, select: { value: true } }), getUserAccess(user.id)]);
  const items = (seen?.value as { id?: string } | null)?.id === RELEASE.id ? [] : releaseItemsFor(access?.modules);
  return Response.json({ data: { id: RELEASE.id, version: RELEASE.version, items } }, { headers: { "Cache-Control": "no-store" } });
}

/** Marca como vistas: vale para a pessoa em qualquer computador ou celular. */
export async function POST() {
  const user = await requireApiSession();
  if (!user) return unauthorized();
  const key = seenKey(user.id);
  const value = { id: RELEASE.id, seenAt: new Date().toISOString() };
  await prisma.crmWorkspaceData.upsert({ where: { key }, create: { key, value }, update: { value } });
  return Response.json({ ok: true });
}
