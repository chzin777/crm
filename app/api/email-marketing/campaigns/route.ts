import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/api-auth";
import { campaignStats, emailTracking, getEmailUsage, senderPreview } from "@/lib/email-marketing/server";
import { EMAIL_STARTERS } from "@/lib/email-marketing/starters";
import { emailError } from "@/app/api/email-marketing/shared";

/** Lista das campanhas de e-mail com o funil, a cota do plano e o remetente configurado. */
export async function GET() {
  const guard = await requireModule("campanhas");
  if (guard.response) return guard.response;
  try {
    const campaigns = await prisma.emailCampaign.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { id: true, name: true, subject: true, status: true, audience: true, scheduledAt: true, startedAt: true, finishedAt: true, note: true, createdByName: true, createdAt: true, updatedAt: true },
    });
    const [stats, usage] = await Promise.all([campaignStats(campaigns.map((item) => item.id)), getEmailUsage()]);
    return NextResponse.json({
      campaigns: campaigns.map((item) => ({ ...item, stats: stats.get(item.id) })),
      usage,
      sender: senderPreview(),
      webhookConfigured: Boolean(process.env.RESEND_WEBHOOK_SECRET),
      tracking: emailTracking(),
    });
  } catch (error) {
    return emailError(error, "listar");
  }
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(200),
  starterId: z.string().max(40).optional(),
  templateId: z.string().max(60).optional(),
  duplicateOf: z.string().max(60).optional(),
});

/** Nova campanha (rascunho): em branco, de um modelo pronto, de um modelo salvo ou cópia de outra campanha. */
export async function POST(request: Request) {
  const guard = await requireModule("campanhas");
  if (guard.response) return guard.response;
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Dê um nome para a campanha." }, { status: 400 });
  try {
    const { name, starterId, templateId, duplicateOf } = parsed.data;
    let content: { subject: string; preheader: string; mode: string; design: Prisma.InputJsonValue | typeof Prisma.DbNull; html: string; fromName?: string; replyTo?: string } | null = null;
    if (duplicateOf) {
      const source = await prisma.emailCampaign.findUnique({ where: { id: duplicateOf } });
      if (!source) return NextResponse.json({ error: "Campanha de origem não encontrada." }, { status: 404 });
      content = { subject: source.subject, preheader: source.preheader, mode: source.mode, design: (source.design ?? Prisma.DbNull) as Prisma.InputJsonValue, html: source.html, fromName: source.fromName, replyTo: source.replyTo };
    } else if (templateId) {
      const template = await prisma.emailTemplate.findUnique({ where: { id: templateId } });
      if (!template) return NextResponse.json({ error: "Modelo não encontrado." }, { status: 404 });
      content = { subject: template.subject, preheader: template.preheader, mode: template.mode, design: (template.design ?? Prisma.DbNull) as Prisma.InputJsonValue, html: template.html };
    } else {
      const starter = EMAIL_STARTERS.find((item) => item.id === starterId) ?? EMAIL_STARTERS[0];
      content = { subject: starter.subject, preheader: starter.preheader, mode: "blocks", design: starter.design() as unknown as Prisma.InputJsonValue, html: "" };
    }
    const campaign = await prisma.emailCampaign.create({
      data: { name, ...content, createdById: guard.user.id, createdByName: guard.user.name },
      select: { id: true },
    });
    return NextResponse.json({ id: campaign.id }, { status: 201 });
  } catch (error) {
    return emailError(error, "criar");
  }
}
