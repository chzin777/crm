import { NextResponse } from "next/server";
import { requireChatActor } from "@/lib/chat/access";
import { regionFilterOptionsFor } from "@/lib/chat/region-filter";

export async function GET() {
  const guard = await requireChatActor();
  if (guard.response) return guard.response;
  const { id, name, isAdmin, capabilities, queueIds } = guard.actor;
  // Filtros de Loja e Estado do /chat: todos recebem; atendente isolado numa região recebe só as lojas/UFs dela.
  const regionFilter = await regionFilterOptionsFor(guard.actor).catch(() => null);
  return NextResponse.json({ id, name, isAdmin, capabilities, queueIds, regionFilter });
}
