"use client";

import type { ReactNode } from "react";
import { CheckCheck, Eye, MessageCircleReply, Send } from "lucide-react";

const int = (value: number) => value.toLocaleString("pt-BR");

/** Barra de progresso do disparo (mesma em /campanhas e /aniversariantes). */
export function CampaignProgressBar({ percent, tone = "default" }: { percent: number; tone?: "default" | "paused" }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full rounded-full transition-all duration-500 ${tone === "paused" ? "bg-[#F7915E]" : "bg-[#002187] dark:bg-[#C4D600]"}`} style={{ width: `${percent}%` }} />
    </div>
  );
}

/** Funil do disparo: enviados, entregues, lidos e respostas, com a passagem da etapa anterior em %. */
export function CampaignFunnelCards({ sent, delivered, read, replied }: { sent: number; delivered: number; read: number; replied: number }) {
  const steps = [
    { label: "Enviados", value: sent, icon: Send, base: sent },
    { label: "Entregues", value: delivered, icon: CheckCheck, base: sent },
    { label: "Lidos", value: read, icon: Eye, base: delivered },
    { label: "Respostas", value: replied, icon: MessageCircleReply, base: delivered },
  ];
  return (
    <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {steps.map((step) => {
        const Icon = step.icon;
        return (
          <div key={step.label} className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/50">
            <p className="flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400"><Icon className="h-3 w-3" />{step.label}</p>
            <p className="mt-1 text-base font-bold tabular-nums text-slate-900 dark:text-white">{int(step.value)}</p>
            <p className="text-[10px] text-slate-400">{step.label !== "Enviados" && step.base > 0 ? `${Math.round((step.value / step.base) * 100)}%` : " "}</p>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Estrutura do modal de detalhes de um disparo: coluna principal (andamento, conteúdo, custos e vendas) com rolagem
 * própria, coluna de destinatários e rodapé. Usada pela campanha (/campanhas) e pelo disparo de aniversário.
 */
export function CampaignDetailsLayout({ main, recipients, footer }: { main: ReactNode; recipients: ReactNode; footer: ReactNode }) {
  return (
    // Celular: colunas empilhadas e o corpo do modal rola inteiro (nada passa por baixo do rodapé); a lista de
    // destinatários tem altura própria com rolagem interna. Desktop: duas colunas, cada uma com a sua rolagem.
    <div className="flex min-h-0 flex-col lg:h-full">
      <div className="grid gap-5 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4 lg:min-h-0 lg:overflow-y-auto lg:pr-1">{main}</div>
        <div className="h-[min(560px,75dvh)] min-w-0 lg:h-auto lg:min-h-0">{recipients}</div>
      </div>
      <footer className="mt-4 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">{footer}</footer>
    </div>
  );
}
