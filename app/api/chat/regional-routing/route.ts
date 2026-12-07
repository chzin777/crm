import { NextResponse } from "next/server";
import { z } from "zod";
import { chatError, requireChatActor } from "@/lib/chat/access";
import { addAudit } from "@/lib/chat/conversation";
import { ensureTocantinsQueue, queueAvailability, readRegionalRouting, saveRegionalRouting } from "@/lib/chat/regional-routing-db";

const body = z.object({
  enabled: z.boolean(),
  botTriage: z.boolean(),
  fallbackWhenOffline: z.boolean(),
  queueId: z.string().trim().min(1).max(80),
  ddds: z.array(z.string().trim().regex(/^\d{2}$/)).max(20),
  cepFrom: z.string().trim().regex(/^\d{5}-?\d{3}$/),
  cepTo: z.string().trim().regex(/^\d{5}-?\d{3}$/),
  adIds: z.array(z.string().trim().min(1).max(80)).max(200),
  adKeywords: z.array(z.string().trim().min(3).max(60)).max(200),
});

/** Roteamento por região (Tocantins): configuração e situação da fila (atendentes vinculados e online). */
export async function GET() {
  const guard = await requireChatActor(undefined, ["filas"]);
  if (guard.response) return guard.response;
  await ensureTocantinsQueue();
  const settings = await readRegionalRouting();
  return NextResponse.json({ data: settings, queue: await queueAvailability(settings.queueId) });
}

export async function PUT(request: Request) {
  const guard = await requireChatActor("chat.queues", ["filas"]);
  if (guard.response) return guard.response;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return chatError("Confira os dados do roteamento (DDD com 2 dígitos, CEP com 8 dígitos, palavras com 3+ letras).", 400);
  const before = await readRegionalRouting();
  const saved = await saveRegionalRouting({ ...parsed.data, cepFrom: parsed.data.cepFrom.replace(/\D/g, ""), cepTo: parsed.data.cepTo.replace(/\D/g, "") });
  await addAudit({ userId: guard.actor.id, action: "regional-routing.update", targetId: "tocantins", before, after: saved });
  return NextResponse.json({ data: saved, queue: await queueAvailability(saved.queueId) });
}
