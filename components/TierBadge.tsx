import { Gem } from "lucide-react";
import { isTier, TIER_META, type Tier } from "@/lib/scoring";

/**
 * Selo compacto do nível no cabeçalho da conversa (/chat): nome em caixa alta, sem quebrar nem cortar no celular.
 * Sem nível definido: chip neutro e discreto ("Sem nível"), sem cor de nível.
 */
export function ChatTierBadge({ tier }: { tier: Tier | null }) {
  if (!tier) {
    return <span title="Cliente ainda sem nível em Clientes VIP" className="inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-px text-[9px] font-semibold uppercase tracking-wide text-slate-400 ring-1 ring-slate-200 dark:text-slate-500 dark:ring-slate-700"><Gem className="h-2.5 w-2.5" aria-hidden />Sem nível</span>;
  }
  const meta = TIER_META[tier];
  return (
    <span title={`Nível do cliente: ${meta.label}`} className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-px text-[9px] font-bold uppercase tracking-wide ring-1 ${meta.badge} ${meta.ring}`}>
      <Gem className="h-2.5 w-2.5" aria-hidden />{tier}
    </span>
  );
}

/** Selo do nível do cliente (Diamante, Ouro, Prata, Bronze). */
export function TierBadge({ tier, score, size = "sm" }: { tier: string; score?: number; size?: "sm" | "md" }) {
  const meta = TIER_META[isTier(tier) ? tier : "BRONZE"];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full font-bold ring-1 ${meta.badge} ${meta.ring} ${size === "md" ? "px-2.5 py-1 text-xs" : "px-2 py-0.5 text-[10px]"}`}>
      <Gem className={size === "md" ? "h-3.5 w-3.5" : "h-3 w-3"} aria-hidden />
      {meta.label}
      {score !== undefined && <span className="font-semibold opacity-80">· {score.toLocaleString("pt-BR")} pts</span>}
    </span>
  );
}
