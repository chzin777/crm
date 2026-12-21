import { requireModule } from "@/lib/api-auth";
import { toPeriod } from "@/lib/instagram/analytics";
import { commentsDashboard, instagramFailure, postsDashboard, storiesDashboard } from "@/lib/instagram/server";

/** KPIs das abas Comentários, Posts e Stories (?painel=comentarios|posts|stories&dias=7|30|90). */
export async function GET(request: Request) {
  const { response } = await requireModule("instagram");
  if (response) return response;
  const search = new URL(request.url).searchParams;
  const days = toPeriod(search.get("dias"));
  try {
    switch (search.get("painel")) {
      case "comentarios": return Response.json({ data: await commentsDashboard(days) });
      case "posts": return Response.json({ data: await postsDashboard(days) });
      case "stories": return Response.json({ data: await storiesDashboard(days) });
      default: return Response.json({ error: "Painel inválido." }, { status: 400 });
    }
  } catch (error) {
    return instagramFailure(error);
  }
}
