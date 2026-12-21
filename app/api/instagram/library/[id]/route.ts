import { requireModule } from "@/lib/api-auth";
import { instagramFailure, openPost } from "@/lib/instagram/server";

/** Um post com números e todos os comentários atualizados. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { response } = await requireModule("instagram");
  if (response) return response;
  try {
    const { id } = await params;
    if (!/^\d{5,30}$/.test(id)) return Response.json({ error: "Post inválido." }, { status: 400 });
    return Response.json({ data: await openPost(id) });
  } catch (error) {
    return instagramFailure(error);
  }
}
