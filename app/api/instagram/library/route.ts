import { requireModule } from "@/lib/api-auth";
import { instagramFailure, listPosts } from "@/lib/instagram/server";

/** Todos os posts da conta, com paginação da Meta. */
export async function GET(request: Request) {
  const { response } = await requireModule("instagram");
  if (response) return response;
  try {
    return Response.json({ data: await listPosts(new URL(request.url).searchParams.get("after")) });
  } catch (error) {
    return instagramFailure(error);
  }
}
