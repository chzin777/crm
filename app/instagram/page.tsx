"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AtSign, CircleDashed, LayoutGrid, MessageCircle, RefreshCw, Send, Settings } from "lucide-react";
import { api } from "@/components/brasil-points/shared";
import { ChatWorkspace } from "@/components/chat/ChatWorkspace";
import { CommentsTab } from "@/components/instagram/CommentsTab";
import { PostsTab } from "@/components/instagram/PostsTab";
import { StoriesTab } from "@/components/instagram/StoriesTab";
import { errorText, REFRESH_MS, type InstagramStatus } from "@/components/instagram/types";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useToast } from "@/components/ToastProvider";

const TABS = [
  { id: "directs", label: "Directs", icon: Send, href: "/instagram" },
  { id: "comentarios", label: "Comentários", icon: MessageCircle, href: "/instagram?aba=comentarios" },
  { id: "posts", label: "Posts", icon: LayoutGrid, href: "/instagram?aba=posts" },
  { id: "stories", label: "Stories", icon: CircleDashed, href: "/instagram?aba=stories" },
] as const;

/** Instagram: directs no mesmo atendimento do WhatsApp, comentários, posts e stories com os números. */
function InstagramWorkspace() {
  const toast = useToast();
  const params = useSearchParams();
  const tab = TABS.find(({ id }) => id === params.get("aba"))?.id ?? "directs";
  const postId = params.get("post");
  const [status, setStatus] = useState<InstagramStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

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
      toast.error("Não foi possível atualizar", errorText(error));
    } finally {
      setSyncing(false);
      setRefreshKey((value) => value + 1);
      refresh();
    }
  };

  const counts = { directs: status?.unread ?? 0, comentarios: status?.pending ?? 0, posts: 0, stories: 0 };
  // Celular com a conversa aberta: a barra das abas some e a conversa usa a tela toda, como no /chat.
  const inConversation = tab === "directs" && Boolean(params.get("c"));

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-white dark:bg-[#07194f]">
      <header className={`h-12 shrink-0 items-center gap-2 border-t border-slate-200/80 px-3 dark:border-slate-800 ${inConversation ? "hidden md:flex" : "flex"}`}>
        <h1 className="sr-only">Instagram</h1>
        <nav aria-label="Seções do Instagram" className="no-scrollbar flex h-full min-w-0 items-stretch gap-1 overflow-x-auto">
          {TABS.map(({ id, label, icon: Icon, href }) => {
            const active = tab === id;
            return (
              <Link key={id} href={href} aria-current={active ? "page" : undefined} className={`relative inline-flex shrink-0 cursor-pointer items-center gap-2 px-2 text-sm sm:px-3 font-semibold transition-colors ${active ? "text-[#051647] dark:text-white" : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"}`}>
                <Icon className="hidden h-4 w-4 sm:block" />
                {label}
                {counts[id] > 0 && <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#C4D600] px-1 text-[10px] font-bold tabular-nums text-[#051647]">{counts[id] > 99 ? "99+" : counts[id]}</span>}
                {active && <span aria-hidden className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[#C4D600]" />}
              </Link>
            );
          })}
        </nav>
        {status?.account && (
          <div className="ml-auto flex min-w-0 items-center gap-1">
            <span className="hidden min-w-0 items-center gap-1.5 truncate text-xs font-medium text-slate-500 sm:inline-flex dark:text-slate-400"><AtSign className="h-3.5 w-3.5 shrink-0" />{status.account.username}</span>
            <button type="button" onClick={() => void sync()} disabled={syncing} title="Buscar novidades no Instagram" aria-label="Buscar novidades no Instagram" className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:cursor-wait disabled:opacity-60 dark:text-slate-300 dark:hover:bg-white/10">
              <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
            </button>
          </div>
        )}
      </header>
      {status && !status.account && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-[#F7915E]/40 bg-[#F7915E]/10 px-4 py-2 text-xs text-slate-700 dark:text-slate-200">
          <span>Nenhuma conta do Instagram conectada: mensagens e comentários novos não chegam.</span>
          {status.canConfigure && <Link href="/configuracoes#instagram" className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#002187] hover:underline dark:text-[#C4D600]"><Settings className="h-3.5 w-3.5" />Conectar em Configurações</Link>}
        </div>
      )}
      {failed && !status && <p role="alert" className="shrink-0 border-t border-slate-200 px-4 py-2 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">Não foi possível carregar a situação do Instagram. Tentando de novo.</p>}
      <div className="min-h-0 flex-1">
        {tab === "directs" && <ChatWorkspace channel="instagram" />}
        {tab === "comentarios" && <CommentsTab refreshKey={refreshKey} onChange={refresh} />}
        {tab === "posts" && <PostsTab postId={postId && /^\d+$/.test(postId) ? postId : null} username={status?.account?.username ?? ""} refreshKey={refreshKey} onChange={refresh} />}
        {tab === "stories" && <StoriesTab refreshKey={refreshKey} />}
      </div>
    </div>
  );
}

export default function InstagramPage() {
  return (
    <Suspense fallback={<div className="flex h-full items-center justify-center"><LoadingSpinner label="Carregando Instagram..." size={32} /></div>}>
      <InstagramWorkspace />
    </Suspense>
  );
}
