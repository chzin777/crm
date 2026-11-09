"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { CalendarClock, CheckCheck, HeartHandshake, Megaphone, MessageSquareText, Star } from "lucide-react";

const VeuCena = dynamic(() => import("@/components/entrada/DarkVeil"), { ssr: false });

/**
 * Painel visual da tela de entrada, no mesmo desenho do SAC Avodah: o fundo
 * animado, ondas saindo do centro e os pedaços da operação do CRM flutuando.
 */
export function Vitrine() {
  return (
    <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
      <div className="absolute inset-0 bg-av-canvas">
        <div className="fundo-veu__tela absolute inset-0">
          <VeuCena
            hueShift={45}
            noiseIntensity={0}
            scanlineIntensity={0}
            speed={0.85}
            scanlineFrequency={0}
            warpAmount={0.3}
            resolutionScale={0.7}
            fps={24}
          />
        </div>

        <div className="absolute inset-0 grid place-items-center lg:pb-[10%] lg:pl-[62%]">
          <div className="relative min-h-[400px] w-[min(86%,760px)] lg:aspect-square">
            <span className="onda-entrada absolute inset-0 rounded-full border border-av-line-strong" />
            <span className="onda-entrada onda-entrada--2 absolute inset-[12%] rounded-full border border-av-line-strong" />
            <span className="onda-entrada onda-entrada--3 absolute inset-[24%] rounded-full border border-av-line-strong" />

            <span className="absolute left-1/2 top-1/2 grid size-[clamp(140px,17vw,210px)] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-[28%] border border-av-line bg-av-surface text-av-acento shadow-[var(--av-pop)] backdrop-blur-xl">
              <HeartHandshake size={92} strokeWidth={1.4} className="size-[46%]" />
            </span>

            <Peca className="left-0 top-[12%] flutua" icone={<MessageSquareText size={19} />} titulo="Nova conversa" detalhe="WhatsApp · agora" />
            <Peca className="right-0 top-[2%] flutua flutua--lento" icone={<Megaphone size={19} />} titulo="Campanha enviada" detalhe="1.240 clientes" />
            <Peca className="-left-[3%] bottom-[27%] flutua flutua--tardio" icone={<CalendarClock size={19} />} titulo="Retorno em 30 dias" detalhe="troca de lente" />
            <Peca className="right-[2%] bottom-[16%] flutua" icone={<Star size={19} />} titulo="NPS 9" detalhe="cliente promotor" />
            <Peca className="bottom-[6%] left-1/2 -translate-x-1/2 flutua flutua--lento" icone={<CheckCheck size={19} />} titulo="Venda fechada" detalhe="óculos de grau" />
          </div>
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-0 p-10 lg:left-auto lg:right-0 lg:w-[40%]">
        <p className="max-w-md text-[26px] font-semibold leading-tight tracking-tight text-av-ink">
          Relacionamento que enxerga o cliente inteiro.
        </p>
        <p className="mt-2 max-w-md text-[14px] leading-relaxed text-av-muted">
          Contatos, conversas, campanhas e vendas da ótica em uma tela só.
        </p>
      </div>
    </div>
  );
}

/** Cartão de vidro com um pedaço da operação. */
function Peca({ className, icone, titulo, detalhe }: { className: string; icone: ReactNode; titulo: string; detalhe: string }) {
  return (
    <span className={`absolute flex items-center gap-3 rounded-2xl border border-av-line bg-av-surface px-4 py-3 text-av-ink shadow-[var(--av-pop)] backdrop-blur-xl ${className}`}>
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-av-sunken text-av-acento">{icone}</span>
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="text-[14px] font-semibold">{titulo}</span>
        <span className="text-[12.5px] text-av-muted">{detalhe}</span>
      </span>
    </span>
  );
}
