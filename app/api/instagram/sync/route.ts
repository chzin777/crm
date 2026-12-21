import { requireModule } from "@/lib/api-auth";
import { instagramFailure, syncInstagram } from "@/lib/instagram/server";

export async function POST() {
  const { response } = await requireModule("instagram");
  if (response) return response;
  try {
    const result = await syncInstagram();
    if (!result) return Response.json({ error: "Nenhuma conta do Instagram conectada." }, { status: 409 });
    if (result.error) return Response.json({ error: result.error }, { status: 502 });
    return Response.json({ data: { ok: true } });
  } catch (error) {
    return instagramFailure(error);
  }
}
