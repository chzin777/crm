import { requireModule } from "@/lib/api-auth";
import { accountOverview, instagramFailure } from "@/lib/instagram/server";

/** Seguidores, alcance e região do público. */
export async function GET() {
  const { response } = await requireModule("instagram");
  if (response) return response;
  try {
    return Response.json({ data: await accountOverview() });
  } catch (error) {
    return instagramFailure(error);
  }
}
