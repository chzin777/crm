import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { storeErpCode, storeFriendlyLabel } from "@/lib/stores";
import { DDD_UF } from "@/lib/service-metrics";
import type { ChatActor } from "@/lib/chat/access";
import { chatScopeRule, regionFilterWhere, type RegionFilterSources } from "@/lib/chat/regional-routing";
import { activeRegionRules } from "@/lib/chat/regional-routing-db";

/**
 * Filtros de Loja e Estado do /chat: todo atendente recebe (o filtro só estreita a visão dele; o escopo de fila
 * vale antes de qualquer filtro). Quem está isolado numa fila regional (ex.: Vendas Tocantins) vê só as lojas e
 * UFs da região dele. Devolve as UFs permitidas, ou null = todas.
 */
export async function regionFilterUfs(actor: ChatActor): Promise<string[] | null> {
  const rule = chatScopeRule({ isAdmin: actor.isAdmin, viewAll: actor.capabilities["chat.viewAll"], queueIds: actor.queueIds }, actor.regionalQueueIds);
  if (rule.mode !== "own" || !actor.regionalQueueIds.some((id) => actor.queueIds.includes(id))) return null;
  const rules = await activeRegionRules().catch(() => []);
  return [...new Set(rules.filter((item) => actor.queueIds.includes(item.queueId)).flatMap((item) => item.ufs.map((uf) => uf.trim().toUpperCase())))].filter(Boolean);
}

/** Opções de Loja/Estado do /chat para o atendente (lojas e UFs da região dele quando isolado). */
export async function regionFilterOptionsFor(actor: ChatActor): Promise<{ stores: StoreOption[]; states: string[] }> {
  const [options, ufs] = await Promise.all([regionFilterOptions(), regionFilterUfs(actor)]);
  if (!ufs) return options;
  return { stores: options.stores.filter((store) => store.state !== null && ufs.includes(store.state)), states: options.states.filter((uf) => ufs.includes(uf)) };
}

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
  if (!code && !/^[A-Z]{2}$/.test(state)) return [];
  // Atendente isolado numa região: loja/UF fora da região dele é ignorada (o escopo de fila já limita a lista).
  const allowed = await regionFilterOptionsFor(actor);
  if (code && !allowed.stores.some((item) => item.code === code)) return [];
  if (state && !allowed.states.includes(state)) return [];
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
