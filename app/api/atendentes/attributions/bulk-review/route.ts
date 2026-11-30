import { requireModule } from "@/lib/api-auth";
import { canManageAttendanceAttributions } from "@/lib/attendants/access";
import { parseBulkReviewBody } from "@/lib/attendants/review-input";
import { reviewAttributions } from "@/lib/attendants/review";

/** Aprovação/reprovação em lote da auditoria de /atendentes (somente admin/gestor), numa única transação. */
export async function POST(request: Request) {
  const guard = await requireModule("atendentes");
  if (guard.response) return guard.response;
  if (!(await canManageAttendanceAttributions(guard.user.id))) {
    return Response.json({ error: "Sem permissão para auditar atendimentos (Permissões: Auditar atendimentos)." }, { status: 403 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Corpo da solicitação inválido." }, { status: 400 });
  }
  const parsed = parseBulkReviewBody(body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  try {
    const result = await reviewAttributions({ ...parsed.value, actorId: guard.user.id });
    if (!result.reviewed.length) return Response.json({ error: "Nenhuma venda atribuída encontrada entre os selecionados." }, { status: 404 });
    return Response.json({ data: { updated: result.reviewed.length, skipped: result.skipped, points: result.points, approved: parsed.value.approved } });
  } catch (error) {
    console.error("[atendentes] falha na revisão em lote:", error);
    return Response.json({ error: "Não foi possível salvar a revisão em lote." }, { status: 500 });
  }
}
