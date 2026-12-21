"use client";

import { useCallback, useEffect, useState } from "react";
import { AtSign, RefreshCw, Settings } from "lucide-react";
import { PageHeader, pageSecondaryButton } from "@/components/PageHeader";
import { api } from "@/components/brasil-points/shared";
import { EmptyState, SegmentedControl } from "@/components/dashboard/DashboardKit";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useToast } from "@/components/ToastProvider";
import { CommentsTab } from "@/components/instagram/CommentsTab";
import { ConnectionDialog } from "@/components/instagram/ConnectionDialog";
import { DirectsTab } from "@/components/instagram/DirectsTab";
import { dateTime, errorText, REFRESH_MS, type InstagramStatus } from "@/components/instagram/types";

type Tab = "directs" | "comments";

/** Instagram: directs e comentários dos posts da conta da empresa. */
export default function InstagramPage() {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("directs");
  const [status, setStatus] = useState<InstagramStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [configuring, setConfiguring] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const load = useCallback(() => api<InstagramStatus>("/api/instagram").then((data) => { setStatus(data); setFailed(false); }).catch(() => setFailed(true)), []);
  const refresh = useCallback(() => void load(), [load]);
  useEffect(() => {
    void load();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load, refresh]);

  const sync = async () => {
    setSyncing(true);
    try {
      await api("/api/instagram/sync", { method: "POST" });
      toast.success("Instagram atualizado");
    } catch (error) {
      toast.error("Não foi possível atualizar", errorText(error), { duration: 9000 });
    } finally {
      setSyncing(false);
      refresh();
    }
  };

  const account = status?.account;
  const hasHistory = Boolean(status && (status.account || status.unread || status.pending));
  return (
    <main className="w-full min-w-0 space-y-4 pb-24">
      <PageHeader title="Instagram" description="Directs e comentários dos posts, respondidos por aqui." meta={account ? `@${account.username}${account.lastSyncAt ? ` · atualizado em ${dateTime(account.lastSyncAt)}` : ""}` : undefined}>
        {hasHistory && <SegmentedControl<Tab> label="Seção" value={tab} onChange={setTab} options={[{ value: "directs", label: `Directs${status?.unread ? ` (${status.unread})` : ""}` }, { value: "comments", label: `Comentários${status?.pending ? ` (${status.pending})` : ""}` }]} />}
        {account && <button type="button" onClick={() => void sync()} disabled={syncing} className={pageSecondaryButton}><RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />Atualizar</button>}
        {status?.canConfigure && <button type="button" onClick={() => setConfiguring(true)} className={pageSecondaryButton}><Settings className="h-4 w-4" />Conexão</button>}
      </PageHeader>
      {account?.lastError && <p role="alert" className="break-words rounded-xl border border-[#F7915E]/40 bg-[#F7915E]/10 px-4 py-3 text-sm text-slate-700 dark:text-slate-200">{account.lastError}</p>}
      {!status ? <div className="py-16">{failed ? <EmptyState icon={AtSign} title="Não foi possível carregar" text="Tentando de novo em instantes." /> : <LoadingSpinner label="Carregando Instagram..." />}</div>
        : !hasHistory ? <EmptyState icon={AtSign} title="Conecte a conta do Instagram" text={status.canConfigure ? "Use o botão Conexão, no topo da página." : "Peça a um administrador para conectar a conta."} />
        : tab === "directs" ? <DirectsTab onChange={refresh} /> : <CommentsTab onChange={refresh} />}
      {configuring && status && <ConnectionDialog status={status} onClose={() => setConfiguring(false)} onChange={refresh} />}
    </main>
  );
}
