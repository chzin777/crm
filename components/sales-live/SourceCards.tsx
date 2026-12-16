"use client";

import { Megaphone, MessageCircle } from "lucide-react";
import { formatMoney, type SaleSource } from "@/lib/sales-live/feed";

type Share = { revenue: number; orders: number; revenuePct: number };
const CARDS: { value: SaleSource; label: string; icon: React.ElementType; title: string }[] = [
  { value: "crm", label: "WhatsApp", icon: MessageCircle, title: "Clientes que conversaram no WhatsApp do CRM até 30 dias antes da compra ou receberam campanha. Vendas sem descontar devoluções." },
  { value: "campaign", label: "Campanhas", icon: Megaphone, title: "Clientes que receberam campanha do CRM dentro da janela de atribuição. Já fazem parte do total do WhatsApp. Vendas sem descontar devoluções." },
];
const percent = (value: number) => `${value.toLocaleString("pt-BR", { maximumFractionDigits: value < 10 ? 1 : 0 })}%`;

/** Cards WhatsApp e Campanhas do card de faturamento: mostram a participação e, ao toque, filtram a tela inteira. */
export function SourceCards({ shares, active, onToggle }: { shares: Record<SaleSource, Share>; active: SaleSource | null; onToggle: (source: SaleSource) => void }) {
  return CARDS.map(({ value, label, icon: Icon, title }) => {
    const share = shares[value];
    const on = active === value;
    return (
      <button key={value} type="button" onClick={() => onToggle(value)} aria-pressed={on} title={`${title} ${on ? "Toque para ver todas as vendas." : "Toque para ver só essas vendas."}`}
        className={`min-w-0 cursor-pointer overflow-hidden rounded-2xl p-2.5 text-left ring-1 transition-colors ${on ? "bg-[#C4D600] text-[#051647] ring-[#C4D600]" : "bg-[#C4D600]/15 text-white ring-[#C4D600]/30 hover:bg-[#C4D600]/25"}`}>
        <span className={`flex min-w-0 items-center gap-1 text-[10px] font-medium uppercase tracking-wide ${on ? "" : "text-[#C4D600]"}`}><Icon className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{label}</span></span>
        <span className="mt-0.5 block truncate text-base font-bold tabular-nums">{percent(share.revenuePct)}</span>
        <span className={`block truncate text-[10px] tabular-nums ${on ? "" : "text-white/60"}`}>{formatMoney(share.revenue)} · {share.orders.toLocaleString("pt-BR")} ped.</span>
      </button>
    );
  });
}
