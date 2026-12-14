import { NextResponse } from "next/server";
import { z } from "zod";
import { requireModule } from "@/lib/api-auth";
import { auditAction } from "@/lib/audit-log";

const AUDIT_TEXT: Record<string, string> = { preview: "Conferiu o público de uma campanha de e-mail", start: "Disparou uma campanha de e-mail", pause: "Pausou uma campanha de e-mail", resume: "Retomou uma campanha de e-mail", cancel: "Cancelou uma campanha de e-mail" };
import { buildAudience, controlCampaign, getEmailUsage, startCampaign, type AudienceInput } from "@/lib/email-marketing/server";
import { estimateDays } from "@/lib/email-marketing/limits";
import { emailError } from "@/app/api/email-marketing/shared";

type Context = { params: Promise<{ id: string }> };

const audienceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("all"), limit: z.number().int().positive().optional() }),
  z.object({ kind: z.literal("contacts"), contactIds: z.array(z.string().max(60)).max(200_000), label: z.string().max(500).optional(), limit: z.number().int().positive().optional() }),
  z.object({ kind: z.literal("emails"), emails: z.array(z.string().max(400)).max(50_000), limit: z.number().int().positive().optional() }),
]);

const bodySchema = z.object({
  action: z.enum(["preview", "start", "pause", "resume", "cancel"]),
  audience: audienceSchema.optional(),
  audienceLabel: z.string().max(500).optional(),
  scheduledAt: z.string().datetime({ offset: true }).nullable().optional(),
});

/** preview = conta o público (sem gravar); start = enfileira e dispara/agenda; pause/resume/cancel = controle. */
export async function POST(request: Request, context: Context) {
  const guard = await requireModule("campanhas");
  if (guard.response) return guard.response;
  const { id } = await context.params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  const { action, audience, audienceLabel, scheduledAt } = parsed.data;
  await auditAction(guard.user, action === "start" && scheduledAt ? "Agendou uma campanha de e-mail" : AUDIT_TEXT[action] ?? "Alterou uma campanha de e-mail", { campanha: id, ...(audienceLabel ? { publico: audienceLabel } : {}) });
  try {
    if (action === "preview" || action === "start") {
      if (!audience) return NextResponse.json({ error: "Escolha o público." }, { status: 400 });
      if (action === "preview") {
        const [{ summary }, usage] = await Promise.all([buildAudience(audience as AudienceInput), getEmailUsage()]);
        return NextResponse.json({ summary, usage, estimatedDays: estimateDays(summary.selected, usage) });
      }
      const summary = await startCampaign(id, audience as AudienceInput, { scheduledAt: scheduledAt ? new Date(scheduledAt) : null, audienceLabel: audienceLabel ?? "" });
      return NextResponse.json({ ok: true, summary });
    }
    await controlCampaign(id, action);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return emailError(error, action);
  }
}
