import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/api-auth";
import { campaignStats, getEmailUsage, senderPreview } from "@/lib/email-marketing/server";
import { emailError } from "@/app/api/email-marketing/shared";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  const guard = await requireModule("campanhas");
  if (guard.response) return guard.response;
  const { id } = await context.params;
  try {
    const campaign = await prisma.emailCampaign.findUnique({ where: { id } });
    if (!campaign) return NextResponse.json({ error: "Campanha não encontrada." }, { status: 404 });
    const [stats, usage] = await Promise.all([campaignStats([id]), getEmailUsage()]);
    return NextResponse.json({ campaign, stats: stats.get(id), usage, sender: senderPreview(), webhookConfigured: Boolean(process.env.RESEND_WEBHOOK_SECRET) });
  } catch (error) {
    return emailError(error, "abrir");
  }
}

const patchSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  subject: z.string().max(250).optional(),
  preheader: z.string().max(250).optional(),
  fromName: z.string().max(80).optional(),
  replyTo: z.string().max(254).optional(),
  mode: z.enum(["blocks", "html"]).optional(),
  design: z.unknown().optional(),
  html: z.string().max(500_000).optional(),
});

/** Salva o rascunho (conteúdo só muda antes do envio; o nome pode mudar sempre). */
export async function PATCH(request: Request, context: Context) {
  const guard = await requireModule("campanhas");
  if (guard.response) return guard.response;
  const { id } = await context.params;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
  try {
    const campaign = await prisma.emailCampaign.findUnique({ where: { id }, select: { status: true } });
    if (!campaign) return NextResponse.json({ error: "Campanha não encontrada." }, { status: 404 });
    const { design, ...rest } = parsed.data;
    const contentChange = Object.keys(parsed.data).some((key) => key !== "name");
    if (contentChange && campaign.status !== "draft") return NextResponse.json({ error: "A campanha já foi disparada: o conteúdo não pode mais mudar. Duplique para editar." }, { status: 409 });
    if (design !== undefined && JSON.stringify(design).length > 500_000) return NextResponse.json({ error: "O layout ficou grande demais." }, { status: 400 });
    const updated = await prisma.emailCampaign.update({
      where: { id },
      data: { ...rest, ...(design !== undefined ? { design: design === null ? Prisma.DbNull : (design as Prisma.InputJsonValue) } : {}) },
      select: { updatedAt: true },
    });
    return NextResponse.json({ ok: true, updatedAt: updated.updatedAt });
  } catch (error) {
    return emailError(error, "salvar");
  }
}

export async function DELETE(_request: Request, context: Context) {
  const guard = await requireModule("campanhas");
  if (guard.response) return guard.response;
  const { id } = await context.params;
  try {
    const campaign = await prisma.emailCampaign.findUnique({ where: { id }, select: { status: true } });
    if (!campaign) return NextResponse.json({ error: "Campanha não encontrada." }, { status: 404 });
    if (["sending", "paused", "scheduled", "preparing"].includes(campaign.status)) return NextResponse.json({ error: "Cancele o envio antes de excluir." }, { status: 409 });
    // Enviadas: os envios somem junto, mas a cota do mês já gasta continua valendo no Resend.
    await prisma.emailCampaign.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return emailError(error, "excluir");
  }
}
