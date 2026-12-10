import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { storeErpCode, storeFriendlyLabel } from "@/lib/stores";
import { DDD_UF } from "@/lib/service-metrics";
import type { ChatActor } from "@/lib/chat/access";
import { chatScopeRule, regionFilterWhere, type RegionFilterSources } from "@/lib/chat/regional-routing";
import { activeRegionRules } from "@/lib/chat/regional-routing-db";

/**
 * Filtros de Loja e Estado do /chat: só para quem tem visão global (admin). Atendente isolado numa fila/região
 * nunca recebe os filtros, e o servidor ignora os parâmetros dele (o escopo de fila vale antes de qualquer filtro).
 */
export const canFilterRegion = (actor: ChatActor) =>
  chatScopeRule({ isAdmin: actor.isAdmin, viewAll: actor.capabilities["chat.viewAll"], queueIds: actor.queueIds }, actor.regionalQueueIds).mode === "all";

export type StoreOption = { code: string; name: string; state: string | null };

/** Lojas ativas com código do VMSet ("LJ 13 ...") e as UFs (lojas primeiro, depois as dos DDDs). */
export async function regionFilterOptions(): Promise<{ stores: StoreOption[]; states: string[] }> {
  const rows = await prisma.store.findMany({ where: { active: true }, select: { number: true, name: true, state: true, city: true, neighborhoods: true } });
  const seen = new Set<string>();
  const stores = rows.flatMap((store) => {
    const code = storeErpCode(store.name);
    if (!code || seen.has(code)) return [];
    seen.add(code);
    // Mesmo rótulo do Vendas ao Vivo: "Loja 18 · Setor Bueno", "Loja 129 · Palmas".
    return [{ code, name: storeFriendlyLabel(rows, code), state: store.state?.trim().toUpperCase() || null }];
  }).sort((a, b) => Number(a.code) - Number(b.code));
  const storeStates = [...new Set(stores.map((store) => store.state).filter((uf): uf is string => !!uf))].sort();
  const others = [...new Set(Object.values(DDD_UF))].filter((uf) => !storeStates.includes(uf)).sort();
  return { stores, states: [...storeStates, ...others] };
}

/** Condições do filtro (vazio = sem filtro ou sem permissão). */
export async function regionFilters(actor: ChatActor, store: string | null, uf: string | null): Promise<Prisma.ChatConversationWhereInput[]> {
  const code = (store ?? "").trim().replace(/^0+(?=\d)/, "").slice(0, 10);
  const state = (uf ?? "").trim().toUpperCase();
  if ((!code && !/^[A-Z]{2}$/.test(state)) || !canFilterRegion(actor)) return [];
  let sources: RegionFilterSources | null = null;
  if (/^[A-Z]{2}$/.test(state)) {
    const [{ stores }, rules] = await Promise.all([regionFilterOptions(), activeRegionRules().catch(() => [])]);
    sources = {
      uf: state,
      storeCodes: stores.filter((item) => item.state === state).map((item) => item.code),
      ddds: Object.entries(DDD_UF).filter(([, value]) => value === state).map(([ddd]) => ddd),
      tags: rules.filter((rule) => rule.ufs.includes(state) && rule.tag).map((rule) => rule.tag),
    };
  }
  return regionFilterWhere(code || null, sources);
}
