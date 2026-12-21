import { requireModule } from "@/lib/api-auth";
import { instagramFailure, privateReplyComment, replyComment, setCommentHandled, setCommentHidden } from "@/lib/instagram/server";

/** Ações no comentário: responder em público, responder no direct, ocultar/mostrar e marcar como tratado. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, response } = await requireModule("instagram");
  if (response) return response;
  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as { action?: unknown; text?: unknown };
  const text = typeof body.text === "string" ? body.text : "";
  try {
    switch (body.action) {
      case "reply": await replyComment(id, text, user.name); break;
      case "direct": await privateReplyComment(id, text, user.name); break;
      case "hide": await setCommentHidden(id, true); break;
      case "show": await setCommentHidden(id, false); break;
      case "done": await setCommentHandled(id, true, user.name); break;
      case "reopen": await setCommentHandled(id, false, user.name); break;
      default: return Response.json({ error: "Ação inválida." }, { status: 400 });
    }
    return Response.json({ data: { ok: true } });
  } catch (error) {
    return instagramFailure(error);
  }
}
