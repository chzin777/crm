import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/api-auth";
import { effectivePresence } from "@/lib/chat/presence-status";

/**
 * Presença atual de cada usuário para /usuarios (atualização em tempo real por consulta curta). Vem do heartbeat do
 * navegador (última atividade/conexão no banco, visível para as duas cores do Blue/Green): sem sinal recente = Offline.
 */
export async function GET() {
  const guard = await requireModule("usuarios");
  if (guard.response) return guard.response;
  const agents = await prisma.chatAgent.findMany({ select: { userId: true, presenceStatus: true, paused: true, lastSeenAt: true, lastActivityAt: true } });
  const now = Date.now();
  const data = Object.fromEntries(agents.map(({ userId, ...agent }) => [userId, effectivePresence(agent, now)]));
  return NextResponse.json({ data, at: new Date(now).toISOString() }, { headers: { "Cache-Control": "no-store" } });
}
