import { NextResponse } from "next/server";
import { z } from "zod";
import { requireModule } from "@/lib/api-auth";
import { sendTestEmail } from "@/lib/email-marketing/server";
import { emailError } from "@/app/api/email-marketing/shared";

type Context = { params: Promise<{ id: string }> };

/** Envia o e-mail de teste para até 5 endereços (conta na cota do plano). */
export async function POST(request: Request, context: Context) {
  const guard = await requireModule("campanhas");
  if (guard.response) return guard.response;
  const { id } = await context.params;
  const parsed = z.object({ to: z.array(z.string().max(254)).min(1).max(5) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Informe de 1 a 5 e-mails." }, { status: 400 });
  try {
    const sent = await sendTestEmail(id, parsed.data.to, guard.user.name ?? "");
    return NextResponse.json({ ok: true, sent });
  } catch (error) {
    return emailError(error, "teste");
  }
}
