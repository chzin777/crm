import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/api-auth";
import { emailError } from "@/app/api/email-marketing/shared";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(_request: Request, context: Context) {
  const guard = await requireModule("campanhas");
  if (guard.response) return guard.response;
  const { id } = await context.params;
  try {
    const removed = await prisma.emailTemplate.deleteMany({ where: { id } });
    if (removed.count === 0) return NextResponse.json({ error: "Modelo não encontrado." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return emailError(error, "excluir modelo");
  }
}
