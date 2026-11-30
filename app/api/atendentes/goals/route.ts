import { randomUUID } from "node:crypto";
import { requireModule } from "@/lib/api-auth";
import { canManageAttendanceAttributions } from "@/lib/attendants/access";
import { prisma } from "@/lib/prisma";
import { parseGoalBody } from "@/lib/attendants/goal-input";


/** Gestor define/edita a meta mensal individual (vendas e/ou faturamento) e a premiação própria do atendente. */
export async function PUT(request: Request) {
  const guard = await requireModule("atendentes", "metricas", "chat");
  if (guard.response) return guard.response;
  if (!(await canManageAttendanceAttributions(guard.user.id))) {
    return Response.json({ error: "Apenas gestores podem definir metas." }, { status: 403 });
  }
  const parsed = parseGoalBody(await request.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const { userId, month, ...goal } = parsed.value;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) return Response.json({ error: "Atendente não encontrado." }, { status: 404 });
  try {
    const saved = await prisma.attendantGoal.upsert({
      where: { userId_month: { userId, month } },
      create: { id: randomUUID(), userId, month, ...goal, updatedById: guard.user.id },
      update: { ...goal, updatedById: guard.user.id },
    });
    return Response.json({ data: { userId: saved.userId, month: saved.month } });
  } catch (error) {
    console.error("[atendentes] falha ao salvar meta:", error);
    return Response.json({ error: "Não foi possível salvar a meta." }, { status: 500 });
  }
}
