import { NextResponse } from "next/server";
import { requireChatActor } from "@/lib/chat/access";
import { canFilterRegion, regionFilterOptions } from "@/lib/chat/region-filter";

export async function GET() {
  const guard = await requireChatActor();
  if (guard.response) return guard.response;
  const { id, name, isAdmin, capabilities, queueIds } = guard.actor;
  // Filtros de Loja e Estado do /chat: só para visão global (admin); atendente isolado não recebe as opções.
  const regionFilter = canFilterRegion(guard.actor) ? await regionFilterOptions().catch(() => null) : null;
  return NextResponse.json({ id, name, isAdmin, capabilities, queueIds, regionFilter });
}
