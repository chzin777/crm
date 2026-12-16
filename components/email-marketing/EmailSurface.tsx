"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * HTML do e-mail isolado do CSS do CRM (shadow DOM): título, imagem e espaçamento saem como no e-mail enviado.
 * Só desenha: cliques e arrastos passam para o elemento em volta (links não abrem durante a edição).
 */
export function EmailSurface({ html, css }: { html: string; css: string }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    const root = element.shadowRoot ?? element.attachShadow({ mode: "open" });
    root.innerHTML = `<style>:host{all:initial;display:block;pointer-events:none}${css}</style>${html}`;
  }, [html, css]);
  return <div ref={host} style={{ pointerEvents: "none" }} />;
}
