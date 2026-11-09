"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { BarraRota } from "./carregamentos";

/**
 * Barra de rota do kit: aparece no clique de um link interno e some quando a nova página chega.
 * O App Router não avisa o início da navegação, então o clique é o sinal.
 */
export function BarraRotaNavegacao({ className = "" }: { className?: string }) {
  const pathname = usePathname();
  const [indo, setIndo] = useState<string | null>(null);

  // Chegou na página nova: a barra sai.
  const [ultimo, setUltimo] = useState(pathname);
  if (ultimo !== pathname) {
    setUltimo(pathname);
    setIndo(null);
  }

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      setIndo(url.pathname);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  // Navegação que não muda o caminho (ou falhou) não pode deixar a barra presa.
  useEffect(() => {
    if (!indo) return;
    const timer = window.setTimeout(() => setIndo(null), 8000);
    return () => window.clearTimeout(timer);
  }, [indo]);

  if (!indo) return null;
  return <BarraRota className={`pointer-events-none ${className}`} />;
}
