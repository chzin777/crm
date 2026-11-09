import type { ReactNode } from "react";
import { IconeCaixa, IconeIA, type Icone } from "./icones";

/** Carregamentos e estados do kit de interface Avodah. Cada um tem seu lugar. */

const juntar = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");

/** Spinner: ações curtas, dentro de cards. `pequeno` herda a cor do texto (botões). */
export function Spinner({ pequeno = false, className }: { pequeno?: boolean; className?: string }) {
  return <span role="status" aria-label="Carregando" className={juntar("av-spin inline-block shrink-0", pequeno && "sm", className)} />;
}

/** Arco: carregamento de página ou de bloco. */
export function Arco({ tamanho = 44, className }: { tamanho?: number; className?: string }) {
  return (
    <svg role="status" aria-label="Carregando" className={juntar("av-arc shrink-0", className)} width={tamanho} height={tamanho} viewBox="0 0 50 50">
      <circle className="tr" cx="25" cy="25" r="20" />
      <circle className="hd" cx="25" cy="25" r="20" />
    </svg>
  );
}

/** Marca: o traço do "A" da Avodah se desenhando. */
export function Traco({ tamanho = 56, className }: { tamanho?: number; className?: string }) {
  return (
    <svg role="status" aria-label="Carregando" className={juntar("av-mark shrink-0", className)} width={tamanho} height={tamanho} viewBox="0 0 64 64">
      <path d="M10 56 30 8l20 48M18 38c10-8 26-10 36-6" />
    </svg>
  );
}

/** Pontos: enviando mensagem. `pequeno` herda a cor do texto. */
export function Pontos({ pequeno = false, className }: { pequeno?: boolean; className?: string }) {
  return (
    <span role="status" aria-label="Enviando" className={juntar("av-dots", pequeno && "sm", className)}>
      <i /><i /><i />
    </span>
  );
}

/** Digitando: o cliente está escrevendo. */
export function Digitando({ className }: { className?: string }) {
  return (
    <span role="status" aria-label="Digitando" className={juntar("av-typing", className)}>
      <i /><i /><i />
    </span>
  );
}

/** IA pensando: só a IA usa roxo. */
export function IaPensando({ texto = "IA pensando…", className }: { texto?: string; className?: string }) {
  return (
    <span role="status" className={juntar("av-ai-think", className)}>
      <IconeIA />
      {texto}
    </span>
  );
}

/** Barra indeterminada; com `valor` (0 a 100) vira barra de progresso. */
export function BarraProgresso({ valor, className }: { valor?: number; className?: string }) {
  const det = typeof valor === "number";
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={det ? Math.round(valor) : undefined}
      className={juntar("av-prog", det && "det", className)}
    >
      <i style={det ? { width: `${Math.max(0, Math.min(100, valor))}%` } : undefined} />
    </div>
  );
}

/** Barra de rota: troca de página. */
export function BarraRota({ className }: { className?: string }) {
  return (
    <div role="progressbar" aria-label="Carregando" className={juntar("av-route", className)}>
      <i />
    </div>
  );
}

/** Bloco de esqueleto avulso. */
export function Esqueleto({ className }: { className?: string }) {
  return <div aria-hidden="true" className={juntar("av-skeleton", className)} />;
}

const LARGURAS: [string, string][] = [["40%", "70%"], ["55%", "35%"], ["30%", "60%"], ["48%", "52%"], ["36%", "66%"]];

/** Esqueleto de lista: avatar, duas linhas e um selo. */
export function EsqueletoLista({ linhas = 3, className }: { linhas?: number; className?: string }) {
  return (
    <div role="status" aria-label="Carregando" className={juntar("grid gap-3 p-4", className)}>
      {Array.from({ length: linhas }, (_, i) => {
        const [a, b] = LARGURAS[i % LARGURAS.length];
        return (
          <div key={i} className="flex items-center gap-3">
            <div className="av-skeleton h-9 w-9 shrink-0 rounded-full" style={{ borderRadius: "50%" }} />
            <div className="grid flex-1 gap-[7px]">
              <div className="av-skeleton h-[11px]" style={{ width: a }} />
              <div className="av-skeleton h-[9px]" style={{ width: b }} />
            </div>
            <div className="av-skeleton h-5 w-[46px]" style={{ borderRadius: 99 }} />
          </div>
        );
      })}
    </div>
  );
}

/** Esqueleto de painel: três indicadores e um gráfico. */
export function EsqueletoPainel({ className }: { className?: string }) {
  return (
    <div role="status" aria-label="Carregando" className={juntar("grid gap-3", className)}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="av-skeleton h-[74px]" />
        <div className="av-skeleton h-[74px]" />
        <div className="av-skeleton h-[74px]" />
      </div>
      <div className="av-skeleton h-24" />
    </div>
  );
}

/** Tela vazia: ilustração no acento, título, texto e ação opcional. */
export function Vazio({
  icone: IconeVazio = IconeCaixa,
  titulo,
  texto,
  acao,
  className,
}: {
  icone?: Icone;
  titulo: string;
  texto?: ReactNode;
  acao?: ReactNode;
  className?: string;
}) {
  return (
    <div className={juntar("grid justify-items-center gap-2.5 px-6 py-8 text-center", className)}>
      <div className="av-empty-ill"><IconeVazio size={28} /></div>
      <b className="text-[15px] font-semibold text-av-ink">{titulo}</b>
      {texto && <p className="max-w-[32ch] text-[13px] text-av-faint">{texto}</p>}
      {acao}
    </div>
  );
}
