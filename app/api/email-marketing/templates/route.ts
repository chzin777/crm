import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/api-auth";
import { emailError } from "@/app/api/email-marketing/shared";

export async function GET() {
  const guard = await requireModule("campanhas");
  if (guard.response) return guard.response;
  try {
    const templates = await prisma.emailTemplate.findMany({ orderBy: { updatedAt: "desc" }, take: 200 });
    return NextResponse.json({ templates });
  } catch (error) {
    return emailError(error, "modelos");
  }
}

const schema = z.object({
  name: z.string().trim().min(1).max(200),
  subject: z.string().max(250).default(""),
  preheader: z.string().max(250).default(""),
  mode: z.enum(["blocks", "html"]),
  design: z.unknown().optional(),
  html: z.string().max(500_000).default(""),
});

/** Salva o layout atual do editor como modelo reaproveitável. */
export async function POST(request: Request) {
  const guard = await requireModule("campanhas");
  if (guard.response) return guard.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Dê um nome para o modelo." }, { status: 400 });
  try {
    const { design, ...rest } = parsed.data;
    const template = await prisma.emailTemplate.create({ data: { ...rest, design: design == null ? Prisma.DbNull : (design as Prisma.InputJsonValue) }, select: { id: true } });
    return NextResponse.json({ id: template.id }, { status: 201 });
  } catch (error) {
    return emailError(error, "salvar modelo");
  }
}
