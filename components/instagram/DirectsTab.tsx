"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Loader2, MessageCircle, Paperclip, Search, Send } from "lucide-react";
import { api, inputClass, primaryButton } from "@/components/brasil-points/shared";
import { cardClass, EmptyState } from "@/components/dashboard/DashboardKit";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useToast } from "@/components/ToastProvider";
import { dateTime, errorText, REFRESH_MS, type Message, type Thread } from "@/components/instagram/types";
import { attachmentLabel, byteLength, DIRECT_MAX_BYTES } from "@/lib/instagram/payload";
import { insideWindow } from "@/lib/whatsapp-window";

const displayName = (thread: Thread) => thread.name || (thread.username ? `@${thread.username}` : "Cliente do Instagram");

export function DirectsTab({ onChange }: { onChange: () => void }) {
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = threads?.find((thread) => thread.id === selectedId) ?? null;

  useEffect(() => {
    let active = true;
    const load = () => api<Thread[]>(`/api/instagram/threads?q=${encodeURIComponent(query)}`)
      .then((data) => { if (active) { setThreads(data); setFailed(false); } })
      .catch(() => { if (active) setFailed(true); });
    const first = setTimeout(load, query ? 300 : 0);
    const timer = setInterval(load, REFRESH_MS);
    return () => { active = false; clearTimeout(first); clearInterval(timer); };
  }, [query]);

  const markRead = useCallback((id: string) => {
    setThreads((current) => current?.map((thread) => (thread.id === id ? { ...thread, unread: 0 } : thread)) ?? null);
    api(`/api/instagram/threads/${encodeURIComponent(id)}/read`, { method: "POST" }).then(onChange).catch(() => undefined);
  }, [onChange]);

  const open = (thread: Thread) => {
    setSelectedId(thread.id);
    if (thread.unread) markRead(thread.id);
  };

  return (
    <div className={`${cardClass} grid h-[calc(100dvh-15rem)] min-h-[460px] overflow-hidden lg:grid-cols-[320px_minmax(0,1fr)]`}>
      <aside className={`${selected ? "hidden lg:flex" : "flex"} min-h-0 min-w-0 flex-col border-slate-200/70 lg:border-r dark:border-white/10`}>
        <div className="relative p-3">
          <Search className="pointer-events-none absolute left-6 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por nome ou @usuário" aria-label="Buscar conversa" className={`${inputClass} pl-9`} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {threads === null ? <div className="p-8">{failed ? <p className="text-center text-sm text-slate-500">Não foi possível carregar as conversas.</p> : <LoadingSpinner label="Carregando conversas..." />}</div>
            : threads.length === 0 ? <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">Nenhuma conversa.</p>
            : threads.map((thread) => (
              <button key={thread.id} type="button" onClick={() => open(thread)} className={`flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left transition-colors ${thread.id === selectedId ? "bg-slate-100 dark:bg-white/10" : "hover:bg-slate-50 dark:hover:bg-white/5"}`}>
                <Picture thread={thread} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-slate-800 dark:text-white">{displayName(thread)}</span>
                    <span className="shrink-0 text-[11px] text-slate-400">{dateTime(thread.lastMessageAt)}</span>
                  </span>
                  <span className={`block truncate text-xs ${thread.unread ? "font-semibold text-slate-700 dark:text-slate-200" : "text-slate-500 dark:text-slate-400"}`}>{thread.preview}</span>
                </span>
                {thread.unread > 0 && <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[#C4D600] px-1.5 text-[11px] font-bold text-[#051647]">{thread.unread}</span>}
              </button>
            ))}
        </div>
      </aside>
      {selected ? <Conversation key={selected.id} thread={selected} onBack={() => setSelectedId(null)} onRead={markRead} onError={(text) => toast.error("Não enviado", text)} />
        : <div className="hidden place-items-center p-6 lg:grid"><EmptyState icon={MessageCircle} title="Escolha uma conversa" text="As mensagens do direct aparecem aqui." /></div>}
    </div>
  );
}

function Picture({ thread }: { thread: Thread }) {
  const [broken, setBroken] = useState(false);
  return thread.pictureUrl && !broken
    // eslint-disable-next-line @next/next/no-img-element -- foto temporária do Instagram, sem otimização
    ? <img src={thread.pictureUrl} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="h-10 w-10 shrink-0 rounded-full object-cover" />
    : <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#051647] text-sm font-semibold text-white dark:bg-white/10">{(thread.name || thread.username || "?")[0].toUpperCase()}</span>;
}

function Conversation({ thread, onBack, onRead, onError }: { thread: Thread; onBack: () => void; onRead: (id: string) => void; onError: (text: string) => void }) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const url = `/api/instagram/threads/${encodeURIComponent(thread.id)}`;

  const load = useCallback(() => api<Message[]>(url).then((data) => { setMessages(data); setFailed(false); }).catch(() => setFailed(true)), [url]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const lastId = messages?.at(-1)?.id;
  useEffect(() => { bottom.current?.scrollIntoView({ block: "end" }); }, [lastId]);
  // Mensagem nova com a conversa aberta na tela já conta como lida.
  useEffect(() => { if (thread.unread && document.visibilityState === "visible") onRead(thread.id); }, [thread.id, thread.unread, onRead]);

  const canReply = thread.lastInboundAt !== null && insideWindow(thread.lastInboundAt);
  const tooLong = byteLength(text.trim()) > DIRECT_MAX_BYTES;
  const send = async () => {
    if (!text.trim() || tooLong || sending) return;
    setSending(true);
    try {
      await api(url, { method: "POST", body: JSON.stringify({ text }) });
      setText("");
      await load();
    } catch (error) {
      onError(errorText(error));
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="flex min-h-0 min-w-0 flex-col">
      <header className="flex items-center gap-3 border-b border-slate-200/70 p-3 dark:border-white/10">
        <button type="button" onClick={onBack} aria-label="Voltar para as conversas" className="grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-slate-500 hover:bg-slate-100 lg:hidden dark:hover:bg-white/10"><ArrowLeft className="h-4 w-4" /></button>
        <Picture thread={thread} />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-800 dark:text-white">{displayName(thread)}</p>
          {thread.username && <a href={`https://www.instagram.com/${encodeURIComponent(thread.username)}/`} target="_blank" rel="noreferrer" className="text-xs text-slate-500 hover:underline dark:text-slate-400">@{thread.username}</a>}
        </div>
      </header>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
        {messages === null ? (failed ? <p className="text-center text-sm text-slate-500">Não foi possível carregar as mensagens.</p> : <LoadingSpinner label="Carregando mensagens..." />) : messages.map((message) => (
          <div key={message.id} className={`flex ${message.inbound ? "justify-start" : "justify-end"}`}>
            <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-sm ${message.inbound ? "bg-slate-100 text-slate-800 dark:bg-white/10 dark:text-slate-100" : "bg-[#051647] text-white dark:bg-[#002187]"}`}>
              {message.deleted ? <p className="italic opacity-70">Mensagem apagada</p> : (
                <>
                  {message.attachments?.map((file, index) => <Attachment key={index} type={file.type} url={file.url} />)}
                  {message.text && <p className="whitespace-pre-wrap break-words">{message.text}</p>}
                </>
              )}
              <p className="mt-1 text-[11px] opacity-60">{message.sentByName ? `${message.sentByName} · ` : ""}{dateTime(message.createdAt)}</p>
            </div>
          </div>
        ))}
        <div ref={bottom} />
      </div>
      <footer className="border-t border-slate-200/70 p-3 dark:border-white/10">
        {canReply ? (
          <>
            <div className="flex items-end gap-2">
              <textarea
                value={text} rows={2} aria-label="Resposta" placeholder="Escreva a resposta" disabled={sending}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }}
                className={`${inputClass} h-auto max-h-40 resize-none py-2`}
              />
              <button type="button" onClick={() => void send()} disabled={sending || tooLong || !text.trim()} className={primaryButton}>{sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Enviar</button>
            </div>
            {tooLong && <p className="mt-1 text-xs text-red-600 dark:text-red-400">Mensagem longa demais para o direct. Divida em duas.</p>}
          </>
        ) : <p className="py-1 text-center text-xs text-slate-500 dark:text-slate-400">Passaram 24 h da última mensagem do cliente. O Instagram libera a resposta quando ele escrever de novo.</p>}
      </footer>
    </section>
  );
}

function Attachment({ type, url }: { type: string; url: string | null }) {
  const [broken, setBroken] = useState(false);
  if (url && type === "image" && !broken) {
    // eslint-disable-next-line @next/next/no-img-element -- mídia temporária do Instagram, sem otimização
    return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="Foto enviada" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="mb-1 max-h-72 rounded-lg" /></a>;
  }
  if (url && type === "audio") return <audio controls src={url} className="mb-1 max-w-full" />;
  if (url && type === "video") return <video controls src={url} className="mb-1 max-h-72 max-w-full rounded-lg" />;
  const label = <><Paperclip className="h-3.5 w-3.5 shrink-0" />{attachmentLabel(type)}</>;
  return url
    ? <a href={url} target="_blank" rel="noreferrer" className="mb-1 flex items-center gap-1.5 text-xs font-semibold underline">{label}</a>
    : <span className="mb-1 flex items-center gap-1.5 text-xs font-semibold opacity-80">{label}</span>;
}
