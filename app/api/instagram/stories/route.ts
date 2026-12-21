import { requireModule } from "@/lib/api-auth";
import { instagramFailure, listStories } from "@/lib/instagram/server";

/** Stories no ar e os já encerrados que o CRM guardou. */
export async function GET() {
  const { response } = await requireModule("instagram");
  if (response) return response;
  try {
    return Response.json({ data: await listStories() });
  } catch (error) {
    return instagramFailure(error);
  }
}
