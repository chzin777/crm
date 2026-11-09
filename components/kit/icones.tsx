import type { ReactNode, SVGProps } from "react";

/**
 * Ícones do kit de interface Avodah: traço 1.8, grade 24px.
 * Mesma assinatura dos ícones do lucide (className, size, strokeWidth) para trocar um pelo outro sem mexer no uso.
 */
export type IconeProps = Omit<SVGProps<SVGSVGElement>, "children"> & { size?: number | string; strokeWidth?: number | string };
export type Icone = (props: IconeProps) => ReactNode;

function criar(nome: string, traco: number, desenho: ReactNode, redondo = true): Icone {
  function IconeKit({ size = 24, strokeWidth, ...props }: IconeProps) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth ?? traco}
        strokeLinecap="round"
        strokeLinejoin={redondo ? "round" : undefined}
        aria-hidden={props["aria-label"] ? undefined : true}
        {...props}
      >
        {desenho}
      </svg>
    );
  }
  IconeKit.displayName = `Icone${nome}`;
  return IconeKit;
}

export const IconeInicio = criar("Inicio", 1.8, <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />);
export const IconeChat = criar("Chat", 1.8, <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.9A8 8 0 1 1 21 12Z" />);
export const IconeTicket = criar("Ticket", 1.8, <><path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z" /><path d="M9 6v12" strokeDasharray="2 2" /></>);
export const IconePessoas = criar("Pessoas", 1.8, <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6 6 0 0 1 3.5 5.5" /></>);
export const IconeFila = criar("Fila", 1.8, <><path d="M4 6h16M4 12h10M4 18h6" /><circle cx="18" cy="16" r="3" /></>, false);
export const IconeLivro = criar("Livro", 1.8, <><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" /><path d="M4 21V5M9 8h6" /></>);
export const IconeIA = criar("IA", 1.8, <><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" /><path d="M19 15l.8 2.2 2.2.8-2.2.8L19 21l-.8-2.2-2.2-.8 2.2-.8z" /></>);
export const IconeAjustes = criar("Ajustes", 1.8, <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>);
export const IconeBusca = criar("Busca", 1.8, <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>, false);
export const IconeSino = criar("Sino", 1.8, <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0" />);
export const IconeCheck = criar("Check", 2.2, <path d="m5 12.5 4.5 4.5L19 7.5" />);
export const IconeAlerta = criar("Alerta", 1.9, <><path d="M12 3 2 20h20z" /><path d="M12 10v4M12 17h.01" /></>, false);
export const IconeMais = criar("Mais", 2, <path d="M12 5v14M5 12h14" />, false);
export const IconeRelogio = criar("Relogio", 1.8, <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>, false);
export const IconeCaixa = criar("Caixa", 1.8, <><path d="M3 13h5l1.5 3h5L16 13h5" /><path d="M5.5 5h13L21 13v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z" /></>);
export const IconeWhats = criar("Whats", 1.8, <><path d="M3.5 20.5l1.3-4.2A8.5 8.5 0 1 1 8 19.6z" /><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-1.8-1.8l.8-1-1-2z" /></>);
