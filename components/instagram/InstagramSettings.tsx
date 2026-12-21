"use client";

import { useCallback, useEffect, useState } from "react";
import { AtSign, Settings } from "lucide-react";
import { api } from "@/components/brasil-points/shared";
import { ConnectionDialog } from "@/components/instagram/ConnectionDialog";
import { dateTime, type InstagramStatus } from "@/components/instagram/types";

/** Cartão da conexão em /configuracoes: situação da conta e acesso à conexão com a Meta. */
export function InstagramSettings() {
  const [status, setStatus] = useState<InstagramStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);

  const load = useCallback(() => api<InstagramStatus>("/api/instagram").then((data) => { setStatus(data); setFailed(false); }).catch(() => setFailed(true)), []);
  useEffect(() => {
    void load();
  }, [load]);

  const account = status?.account;
  const items = [
    { label: "Status", value: failed ? "Indisponível" : !status ? "Verificando..." : account ? "Conectado" : "Desconectado", tone: status ? Boolean(account) : undefined },
    { label: "Conta", value: account ? `@${account.username}` : "—" },
    { label: "Conectada por", value: account ? `${account.connectedByName || "—"} · ${dateTime(account.connectedAt)}` : "—" },
    { label: "Último aviso em tempo real", value: account?.lastWebhookAt ? dateTime(account.lastWebhookAt) : "—" },
    { label: "Última conferência", value: account?.lastSyncAt ? dateTime(account.lastSyncAt) : "—" },
    { label: "Directs de clientes", value: !account ? "—" : account.directsPending ? "Aguardando a Meta" : "Liberados", tone: account ? !account.directsPending : undefined },
  ];

  return (
    <section id="instagram" className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#07194f] sm:p-6">
      <div className="mb-5 flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#002187]/10 text-[#002187] dark:bg-[#C4D600]/15 dark:text-[#C4D600]"><AtSign className="h-4 w-4" /></span>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Instagram</h2>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Conta conectada ao CRM para directs e comentários dos posts.</p>
          </div>
        </div>
        {status?.canConfigure && (
          <button type="button" onClick={() => setOpen(true)} className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/5">
            <Settings className="h-3.5 w-3.5" /> {account ? "Gerenciar conexão" : "Conectar"}
          </button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {items.map((item) => (
          <div key={item.label} className="min-w-0 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{item.label}</p>
            <p title={item.value} className="mt-1 flex min-w-0 items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white">
              {item.tone !== undefined && <span className={`h-2 w-2 shrink-0 rounded-full ${item.tone ? "bg-[#C4D600]" : "bg-[#F7915E]"}`} />}
              <span className="truncate">{item.value}</span>
            </p>
          </div>
        ))}
      </div>
      {account?.directsPending && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-white/5 dark:text-slate-300">A Meta ainda não aprovou o acesso às mensagens. Até lá, só chegam directs de quem tem função no app. Os comentários funcionam normalmente.</p>}
      {account?.lastError && <p role="alert" className="mt-3 break-words rounded-lg border border-[#F7915E]/50 bg-[#F7915E]/10 p-3 text-xs text-[#9a3d12] dark:text-[#F7915E]">{account.lastError}</p>}
      {open && status && <ConnectionDialog status={status} onClose={() => setOpen(false)} onChange={() => void load()} />}
    </section>
  );
}
