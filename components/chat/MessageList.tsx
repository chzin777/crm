"use client";
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { AlertCircle, Check, CheckCheck, CornerUpLeft, Download, FileIcon, Mic, RotateCcw, Smile } from "lucide-react";
import { Digitando, Esqueleto, Pontos, Vazio } from "@/components/kit/carregamentos";
import { IconeChat } from "@/components/kit/icones";
import { AudioPlayer } from "@/components/chat/AudioPlayer";
import { MediaViewer } from "@/components/chat/MediaViewer";
import { clockTime, dayLabel, fileSize } from "@/lib/chat/format";
import { mergeMessages, replaceMessage } from "@/lib/chat/reconcile";
import type { ChatDelivery, ChatMessageItem } from "@/lib/chat/types";

export type MessageListHandle = {
  add: (message: ChatMessageItem) => void;
  replace: (id: string, message: ChatMessageItem) => void;
  remove: (id: string) => void;
  refresh: () => void;
  holdRefresh: () => void;
  releaseRefresh: () => void;
};

function Delivery({ delivery, reason, onLime }: { delivery: ChatDelivery | null; reason: string | null; onLime: boolean }) {
  if (delivery === "sending") return <Pontos pequeno />;
  if (delivery === "sent") return <Check className="h-3.5 w-3.5" aria-label="Enviada" />;
  if (delivery === "delivered") return <CheckCheck className="h-3.5 w-3.5" aria-label="Entregue" />;
  // "Lida" em azul, como no WhatsApp: contrasta com o balão verde-água nos dois temas.
  if (delivery === "read") return <CheckCheck className={`h-3.5 w-3.5 text-av-info ${onLime ? "" : "opacity-90"}`} aria-label="Lida" />;
  if (delivery === "failed") return <span title={reason ?? "Falha no envio"}><AlertCircle className="h-3.5 w-3.5 text-av-critical" aria-label="Falhou" /></span>;
  return null;
}

const mediaUrl = (message: ChatMessageItem) => message.attachment?.localUrl ?? `/api/chat/media/${message.id}`;

const MISSING_MEDIA: Record<string, { icon: typeof Mic; label: string }> = {
  audio: { icon: Mic, label: "Áudio indisponível" },
  sticker: { icon: Smile, label: "Figurinha indisponível" },
  image: { icon: FileIcon, label: "Imagem indisponível" },
  video: { icon: FileIcon, label: "Vídeo indisponível" },
  document: { icon: FileIcon, label: "Documento indisponível" },
};

/** Quando o download falha, a mensagem fica gravada só com o rótulo do tipo, sem arquivo. */
const LABEL_KINDS: Record<string, string> = {
  "[Áudio]": "audio",
  "[Figurinha]": "sticker",
  "[Imagem]": "image",
  "[Vídeo]": "video",
  "[Documento]": "document",
};

function MissingMedia({ kind, onRetry }: { kind: string; onRetry?: () => Promise<boolean> }) {
  const [retrying, setRetrying] = useState(false);
  const [failed, setFailed] = useState(false);
  const { icon: Icon, label } = MISSING_MEDIA[kind] ?? MISSING_MEDIA.document;

  const retry = async () => {
    setRetrying(true);
    setFailed(false);
    const done = await onRetry?.();
    setFailed(!done);
    setRetrying(false);
  };

  return (
    <div className="flex items-center gap-1.5 text-sm">
      <span title="O arquivo não pôde ser baixado do WhatsApp." className="flex items-center gap-1.5 italic opacity-70">
        <Icon className="h-4 w-4 shrink-0" />
        {label}
      </span>
      {onRetry && (
        <button
          type="button"
          title={failed ? "Ainda indisponível. Tentar baixar novamente" : "Tentar baixar novamente"}
          aria-label="Tentar baixar novamente"
          disabled={retrying}
          onClick={() => void retry()}
          className={`cursor-pointer rounded p-1 transition-colors hover:bg-black/10 disabled:cursor-not-allowed dark:hover:bg-white/10 ${failed ? "text-red-500" : "opacity-70"}`}
        >
          <RotateCcw className={`h-3.5 w-3.5 ${retrying ? "animate-spin" : ""}`} />
        </button>
      )}
    </div>
  );
}

function Sticker({ message, onOpen }: { message: ChatMessageItem; onOpen: () => void }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span title="Não foi possível carregar a figurinha" className="grid h-32 w-32 place-items-center rounded-xl bg-slate-200/60 text-slate-400 dark:bg-white/5">
        <Smile className="h-8 w-8" />
      </span>
    );
  }
  return (
    <button type="button" onClick={onOpen} aria-label="Abrir figurinha" className="block cursor-pointer">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={mediaUrl(message)} alt="Figurinha" loading="lazy" onError={() => setFailed(true)} className="h-40 w-40 object-contain" />
    </button>
  );
}

function Attachment({ message, onOpen }: { message: ChatMessageItem; onOpen: () => void }) {
  const attachment = message.attachment!;
  if (attachment.kind === "sticker") return <Sticker message={message} onOpen={onOpen} />;
  if (attachment.kind === "image") {
    return (
      <button type="button" onClick={onOpen} aria-label={`Abrir ${attachment.name}`} className="mb-1 block cursor-pointer">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={mediaUrl(message)} alt={attachment.name} loading="lazy" className="max-h-64 rounded-lg object-contain" />
      </button>
    );
  }
  if (attachment.kind === "video") return <video src={mediaUrl(message)} controls preload="metadata" className="mb-1 max-h-64 rounded-lg" />;
  if (attachment.kind === "audio") return <AudioPlayer src={mediaUrl(message)} />;
  return (
    <a href={mediaUrl(message)} target="_blank" rel="noreferrer" className="mb-1 flex cursor-pointer items-center gap-2 rounded-lg bg-black/10 p-2 dark:bg-white/10">
      <FileIcon className="h-5 w-5 shrink-0 opacity-70" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-medium">{attachment.name}</span>
        <span className="block text-[10px] opacity-70">{fileSize(attachment.size)}</span>
      </span>
      <Download className="h-4 w-4 shrink-0 opacity-70" />
    </a>
  );
}

type Props = {
  conversationId: string;
  tick: number;
  onReply?: (message: ChatMessageItem) => void;
  listRef?: Ref<MessageListHandle>;
};

export function MessageList({ conversationId, tick, onReply, listRef }: Props) {
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [viewing, setViewing] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const restoreFrom = useRef<number | null>(null);
  const pendingScroll = useRef<"instant" | "smooth" | null>(null);
  const refreshHolds = useRef(0);
  const refreshDeferred = useRef(false);

  const isNearBottom = () => {
    const box = scroller.current;
    return !box || box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  };

  const merge = useCallback((incoming: ChatMessageItem[]) => {
    setMessages((current) => mergeMessages(current, incoming));
  }, []);

  const retryMedia = async (messageId: string) => {
    const response = await fetch(`/api/chat/media/${messageId}/retry`, { method: "POST" }).catch(() => null);
    if (!response?.ok) return false;
    merge([(await response.json()) as ChatMessageItem]);
    return true;
  };

  const fetchLatest = useCallback(async () => {
    const response = await fetch(`/api/chat/conversations/${conversationId}/messages`, { cache: "no-store" });
    if (!response.ok) throw new Error("Falha ao carregar mensagens.");
    return (await response.json()) as { items: ChatMessageItem[]; nextCursor: string | null };
  }, [conversationId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setMessages([]);
    setCursor(null);
    fetchLatest()
      .then((data) => {
        if (!active) return;
        pendingScroll.current = "instant";
        setMessages(data.items);
        setCursor(data.nextCursor);
      })
      .catch((error) => console.error("[chat]", error))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchLatest]);

  const refresh = useCallback(() => {
    if (refreshHolds.current > 0) {
      refreshDeferred.current = true;
      return;
    }
    fetchLatest()
      .then((data) => {
        if (isNearBottom()) pendingScroll.current = "smooth";
        merge(data.items);
      })
      .catch((error) => console.error("[chat]", error));
  }, [fetchLatest, merge]);

  const firstTick = useRef(tick);
  useEffect(() => {
    if (tick === firstTick.current) return;
    firstTick.current = tick;
    refresh();
  }, [tick, refresh]);

  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) return;
    if (restoreFrom.current !== null) {
      box.scrollTop += box.scrollHeight - restoreFrom.current;
      restoreFrom.current = null;
    } else if (pendingScroll.current) {
      box.scrollTo({ top: box.scrollHeight, behavior: pendingScroll.current === "smooth" ? "smooth" : "auto" });
    }
    pendingScroll.current = null;
  }, [messages]);

  useImperativeHandle(listRef, () => ({
    add: (message) => {
      pendingScroll.current = "smooth";
      setMessages((current) => [...current, message]);
    },
    replace: (id, message) => setMessages((current) => replaceMessage(current, id, message)),
    remove: (id) => setMessages((current) => current.filter((item) => item.id !== id)),
    refresh,
    holdRefresh: () => {
      refreshHolds.current += 1;
    },
    releaseRefresh: () => {
      refreshHolds.current = Math.max(0, refreshHolds.current - 1);
      if (refreshHolds.current > 0 || !refreshDeferred.current) return;
      refreshDeferred.current = false;
      refresh();
    },
  }), [refresh]);

  // "Digitando…" do cliente: consulta leve enquanto a conversa está aberta e a aba visível.
  const [presence, setPresence] = useState<"composing" | "recording" | null>(null);
  useEffect(() => {
    let alive = true;
    const check = async () => {
      if (document.hidden) return;
      const response = await fetch(`/api/chat/conversations/${conversationId}/presence`, { cache: "no-store" }).catch(() => null);
      if (!alive || !response?.ok) return;
      const data = (await response.json().catch(() => null)) as { presence?: "composing" | "recording" | null } | null;
      setPresence(data?.presence ?? null);
    };
    void check();
    const timer = window.setInterval(check, 3000);
    return () => {
      alive = false;
      window.clearInterval(timer);
      setPresence(null);
    };
  }, [conversationId]);

  useEffect(() => {
    if (presence && isNearBottom()) scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [presence]);

  const loadOlder = async () => {
    if (!cursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const response = await fetch(`/api/chat/conversations/${conversationId}/messages?cursor=${cursor}`, { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as { items: ChatMessageItem[]; nextCursor: string | null };
      restoreFrom.current = scroller.current?.scrollHeight ?? null;
      merge(data.items);
      setCursor(data.nextCursor);
    } finally {
      setLoadingOlder(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-0 flex-1 flex-col justify-end gap-3 bg-slate-100/70 p-4 dark:bg-av-sunken" role="status" aria-label="Carregando mensagens">
        <Esqueleto className="h-10 w-[46%]" />
        <Esqueleto className="ml-auto h-14 w-[52%]" />
        <Esqueleto className="h-8 w-[34%]" />
        <Esqueleto className="ml-auto h-10 w-[40%]" />
      </div>
    );
  }

  return (
    <div className="relative isolate min-h-0 flex-1 overflow-hidden bg-slate-100/70 dark:bg-av-sunken">
    {/* Fora da área de rolagem, para a textura cobrir a tela inteira e não rolar com as mensagens. */}
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 bg-repeat opacity-[0.035] [background-size:360px_auto] dark:opacity-[0.025] dark:invert" style={{ backgroundImage: "url('/images/chat-bg-glasses.svg')" }} />
    <div
      ref={scroller}
      onScroll={(event) => {
        if (event.currentTarget.scrollTop < 80) void loadOlder();
      }}
      className="absolute inset-0 z-10 overflow-y-auto p-4"
    >
      {messages.length === 0 ? (
        <div className="flex h-full items-center justify-center">
          <Vazio icone={IconeChat} titulo="Nenhuma mensagem ainda" texto="Quando o cliente escrever ou você enviar algo, a conversa aparece aqui." />
        </div>
      ) : (
        <div className="space-y-3">
          {loadingOlder && <div className="flex justify-center py-1"><Pontos pequeno className="text-av-faint" /></div>}
          {messages.map((message, index) => {
            const newDay = index === 0 || dayLabel(messages[index - 1].createdAt) !== dayLabel(message.createdAt);
            const fromUs = message.author === "agent" || message.author === "bot";
            const sticker = message.attachment?.kind === "sticker" && !message.text;
            const missing = message.author === "customer" && !message.attachment ? message.pendingMedia ?? LABEL_KINDS[message.text] : undefined;
            return (
              <div key={message.id} id={`msg-${message.id}`} className="scroll-mt-4">
                {newDay && (
                  <div className="mb-3 flex justify-center">
                    <span className="rounded-full bg-white/80 px-3 py-1 text-[10px] font-medium text-slate-500 shadow-sm dark:bg-slate-800 dark:text-slate-300">{dayLabel(message.createdAt)}</span>
                  </div>
                )}
                {message.author === "system" ? (
                  <div className="flex justify-center">
                    <span className="max-w-[85%] rounded-lg bg-slate-200/70 px-3 py-1.5 text-center text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {message.text} · {clockTime(message.createdAt)}
                    </span>
                  </div>
                ) : (
                  <div className={`group flex items-center gap-1 ${fromUs ? "justify-end" : "justify-start"}`}>
                    {fromUs && onReply && !message.internal && (
                      <button type="button" title="Responder" aria-label="Responder" onClick={() => onReply(message)} className="cursor-pointer rounded p-1 text-slate-400 opacity-0 transition-opacity hover:text-slate-600 group-hover:opacity-100 dark:hover:text-slate-200">
                        <CornerUpLeft className="h-4 w-4" />
                      </button>
                    )}
                    <div
                      className={sticker ? "relative max-w-[75%] text-slate-900 dark:text-white" : `max-w-[75%] rounded-2xl px-4 py-2.5 shadow-sm ${
                        message.internal
                          ? "rounded-br-sm border border-dashed border-av-warm bg-av-warm/15 text-slate-900 dark:text-white"
                          : message.author === "bot"
                            ? "rounded-br-sm border border-dashed border-av-ai/40 bg-av-ai-ghost text-av-ai"
                            : fromUs
                              ? "rounded-br-sm bg-[#cbe8e3] text-[#05302c] dark:bg-[#124742] dark:text-[#e6f6f3]"
                              : "rounded-bl-sm border border-av-line bg-av-surface text-av-ink"
                      }`}
                    >
                      {(message.internal || message.author === "bot" || (fromUs && message.authorName)) && (
                        <p className="mb-1 text-[10px] font-semibold opacity-80">
                          {message.internal ? `Nota interna · ${message.authorName ?? ""}` : message.authorName ?? "Atendimento automático"}
                        </p>
                      )}
                      {message.replyTo && (
                        <button
                          type="button"
                          onClick={() => message.replyTo?.messageId && document.getElementById(`msg-${message.replyTo.messageId}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
                          className="mb-2 block w-full cursor-pointer rounded-lg border-l-4 border-current bg-black/10 px-2 py-1 text-left text-xs dark:bg-white/10"
                        >
                          <span className="block font-semibold opacity-80">{message.replyTo.author}</span>
                          <span className="line-clamp-2 opacity-80">{message.replyTo.text}</span>
                        </button>
                      )}
                      {message.attachment && <Attachment message={message} onOpen={() => setViewing(message.id)} />}
                      {missing && <MissingMedia kind={missing} onRetry={message.pendingMedia && onReply ? () => retryMedia(message.id) : undefined} />}
                      {message.text && !(missing && LABEL_KINDS[message.text]) && <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{message.text}</p>}
                      <div className={sticker ? "absolute bottom-1 right-1 flex items-center gap-1 rounded-full bg-black/45 px-1.5 py-0.5 text-[10px] text-white shadow-sm" : `mt-1 flex items-center gap-1 text-[10px] opacity-70 ${fromUs ? "justify-end" : "justify-start"}`}>
                        <span>{clockTime(message.createdAt)}</span>
                        {fromUs && !message.internal && <Delivery delivery={message.delivery} reason={message.failureReason} onLime={message.author === "agent"} />}
                      </div>
                      {message.delivery === "failed" && <p className="mt-1 text-[10px] font-medium text-av-critical">{message.failureReason ?? "Falha no envio"}</p>}
                    </div>
                    {!fromUs && onReply && (
                      <button type="button" title="Responder" aria-label="Responder" onClick={() => onReply(message)} className="cursor-pointer rounded p-1 text-slate-400 opacity-0 transition-opacity hover:text-slate-600 group-hover:opacity-100 dark:hover:text-slate-200">
                        <CornerUpLeft className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {presence && (
            <div className="flex items-center gap-2" aria-live="polite">
              <Digitando />
              <span className="text-[11px] text-av-faint">{presence === "recording" ? "gravando áudio…" : "digitando…"}</span>
            </div>
          )}
        </div>
      )}
      {viewing && (
        <MediaViewer
          startId={viewing}
          onClose={() => setViewing(null)}
          images={messages.filter((message) => message.attachment?.kind === "image" || message.attachment?.kind === "sticker").map((message) => ({ id: message.id, url: mediaUrl(message), name: message.attachment!.name }))}
        />
      )}
    </div>
    </div>
  );
}
