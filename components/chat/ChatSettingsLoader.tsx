"use client";

import { useEffect, useState, type ReactNode } from "react";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import type { QueueAgent, QueueRecord } from "@/components/chat/QueueBoard";

type Loaded = { queues: QueueRecord[]; agents: QueueAgent[]; canManage: boolean };

/**
 * Carrega filas e equipe do atendimento para os painéis de configuração que moram fora de /filas
 * (menu/silêncio/encerramento em /automacoes, horário em /configuracoes). Sem permissão de gestão, avisa em vez de quebrar.
 */
export function ChatSettingsLoader({ children }: { children: (data: Loaded) => ReactNode }) {
  const [data, setData] = useState<Loaded | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/chat/queues", { cache: "no-store" }), fetch("/api/chat/team", { cache: "no-store" })])
      .then(async ([queueResponse, teamResponse]) => {
        const queues = queueResponse.ok ? ((await queueResponse.json()) as { data: QueueRecord[] }).data : [];
        const agents = teamResponse.ok ? ((await teamResponse.json()) as { data: QueueAgent[] }).data : [];
        if (active) setData({ queues, agents, canManage: teamResponse.ok });
      })
      .catch(() => { if (active) setData({ queues: [], agents: [], canManage: false }); });
    return () => { active = false; };
  }, []);

  if (!data) return <div className="flex h-40 items-center justify-center"><LoadingSpinner label="Carregando configurações do atendimento..." /></div>;
  if (!data.canManage) return <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">Só quem gerencia as filas do atendimento pode editar esta configuração.</p>;
  return <>{children(data)}</>;
}
