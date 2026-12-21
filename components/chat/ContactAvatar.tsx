"use client";

import { useState, type ReactNode } from "react";

/** Foto dentro do círculo do avatar; sem foto, ou se ela não abrir, ficam as iniciais. */
export function ContactAvatar({ url, children }: { url?: string | null; children: ReactNode }) {
  const [broken, setBroken] = useState<string | null>(null);
  return url && broken !== url
    // eslint-disable-next-line @next/next/no-img-element -- foto da Meta com endereço temporário, sem otimização
    ? <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(url)} className="h-full w-full rounded-full object-cover" />
    : <>{children}</>;
}
