"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, Eye, EyeOff, ImageIcon, Loader2, MessageCircle, MessageSquareReply, RotateCcw, Send } from "lucide-react";
import { api, ghostButton, inputClass, primaryButton } from "@/components/brasil-points/shared";
import { cardClass, EmptyState, Pagination, SegmentedControl } from "@/components/dashboard/DashboardKit";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useToast } from "@/components/ToastProvider";
import { dateTime, errorText, REFRESH_MS, type Comment } from "@/components/instagram/types";
import { PRIVATE_REPLY_MS } from "@/lib/instagram/payload";

type Filter = "pending" | "all" | "hidden";
type Action = "reply" | "direct" | "hide" | "show" | "done" | "reopen";
const DONE: Record<Action, string> = { reply: "Resposta publicada", direct: "Direct enviado", hide: "Comentário ocultado", show: "Comentário visível de novo", done: "Marcado como tratado", reopen: "Voltou para pendentes" };

export function CommentsTab({ onChange }: { onChange: () => void }) {
  const [filter, setFilter] = useState<Filter>("pending");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ key: string; total: number; pageSize: number; items: Comment[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const key = `filter=${filter}&page=${page}`;

  const load = useCallback(async (isActive: () => boolean = () => true) => {
    try {
      const result = await api<{ total: number; pageSize: number; items: Comment[] }>(`/api/instagram/comments?${key}`);
      if (isActive()) { setData({ key, ...result }); setFailed(false); }
    } catch {
      if (isActive()) setFailed(true);
    }
  }, [key]);
  useEffect(() => {
    let active = true;
    const run = () => void load(() => active);
    run();
    const timer = setInterval(run, REFRESH_MS);
    return () => { active = false; clearInterval(timer); };
  }, [load]);

  const current = data?.key === key ? data : null;
  return (
    <div className="space-y-3">
      <SegmentedControl<Filter> label="Filtro" value={filter} onChange={(next) => { setFilter(next); setPage(1); }} options={[{ value: "pending", label: "Pendentes" }, { value: "all", label: "Todos" }, { value: "hidden", label: "Ocultos" }]} />
      {!current ? (failed ? <EmptyState icon={MessageCircle} title="Não foi possível carregar" text="Tentando de novo em instantes." /> : <div className="py-12"><LoadingSpinner label="Carregando comentários..." /></div>)
        : current.items.length === 0 ? <EmptyState icon={MessageCircle} title={filter === "pending" ? "Tudo respondido" : "Nenhum comentário"} text={filter === "pending" ? "Comentários novos aparecem aqui sozinhos." : "Nada para mostrar neste filtro."} />
        : current.items.map((comment) => <CommentCard key={comment.id} comment={comment} onChanged={async () => { await load(); onChange(); }} />)}
      {current && (current.total > current.pageSize || page > 1) && <Pagination page={page} pageSize={current.pageSize} total={current.total} noun="comentários" onChange={setPage} />}
    </div>
  );
}

function CommentCard({ comment, onChanged }: { comment: Comment; onChanged: () => Promise<void> }) {
  const toast = useToast();
  const [mode, setMode] = useState<"reply" | "direct" | null>(null);
  const [text, setText] = useState("");
  const [running, setRunning] = useState<Action | null>(null);
  const [now] = useState(() => Date.now());
  const canDirect = !comment.privateReplyText && now - new Date(comment.createdAt).getTime() < PRIVATE_REPLY_MS;

  const run = async (action: Action) => {
    if (running) return;
    setRunning(action);
    try {
      await api(`/api/instagram/comments/${encodeURIComponent(comment.id)}`, { method: "POST", body: JSON.stringify({ action, text }) });
      toast.success(DONE[action]);
      setMode(null);
      setText("");
      await onChanged();
    } catch (error) {
      toast.error("Não foi possível concluir", errorText(error));
    } finally {
      setRunning(null);
    }
  };
  const choose = (next: "reply" | "direct") => setMode((current) => (current === next ? null : next));

  return (
    <article className={`${cardClass} flex flex-col gap-4 p-4 sm:flex-row`}>
      <PostThumb media={comment.media} />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          <span className="text-sm font-semibold text-slate-800 dark:text-white">{comment.username ? `@${comment.username}` : "Usuário do Instagram"}</span>
          <span>{dateTime(comment.createdAt)}</span>
          {comment.parentId && <span>em resposta a outro comentário</span>}
          {comment.hidden && <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-semibold dark:bg-white/10">Oculto</span>}
        </div>
        <p className="whitespace-pre-wrap break-words text-sm text-slate-700 dark:text-slate-200">{comment.text || "(sem texto)"}</p>
        {comment.media?.caption && <p className="line-clamp-1 text-xs text-slate-400">Post: {comment.media.caption}</p>}
        {comment.replyText && <Answer label="Resposta pública" text={comment.replyText} by={comment.handledByName} />}
        {comment.privateReplyText && <Answer label="Enviado no direct" text={comment.privateReplyText} by={comment.handledByName} />}
        <div className="flex flex-wrap gap-2 pt-1">
          {!comment.hidden && <button type="button" onClick={() => choose("reply")} className={ghostButton}><MessageSquareReply className="h-3.5 w-3.5" />Responder</button>}
          {canDirect && <button type="button" onClick={() => choose("direct")} className={ghostButton}><Send className="h-3.5 w-3.5" />Responder no direct</button>}
          <button type="button" disabled={running !== null} onClick={() => void run(comment.hidden ? "show" : "hide")} className={ghostButton}>{comment.hidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}{comment.hidden ? "Mostrar" : "Ocultar"}</button>
          <button type="button" disabled={running !== null} onClick={() => void run(comment.handledAt ? "reopen" : "done")} className={ghostButton}>{comment.handledAt ? <RotateCcw className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}{comment.handledAt ? "Voltar para pendentes" : "Marcar como tratado"}</button>
          {comment.media?.permalink && <a href={comment.media.permalink} target="_blank" rel="noreferrer" className={ghostButton}><ExternalLink className="h-3.5 w-3.5" />Ver post</a>}
        </div>
        {mode && (
          <div className="space-y-2 pt-1">
            <textarea autoFocus rows={2} value={text} disabled={running !== null} onChange={(event) => setText(event.target.value)} aria-label={mode === "reply" ? "Resposta pública" : "Mensagem no direct"} placeholder={mode === "reply" ? "Resposta pública, visível para todos no post" : "Mensagem no direct (uma por comentário)"} className={`${inputClass} h-auto resize-y py-2`} />
            <button type="button" disabled={!text.trim() || running !== null} onClick={() => void run(mode)} className={primaryButton}>{running === mode && <Loader2 className="h-4 w-4 animate-spin" />}{mode === "reply" ? "Publicar resposta" : "Enviar direct"}</button>
          </div>
        )}
      </div>
    </article>
  );
}

const Answer = ({ label, text, by }: { label: string; text: string; by: string | null }) => (
  <p className="break-words rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-white/5 dark:text-slate-300"><strong>{label}{by ? ` · ${by}` : ""}:</strong> {text}</p>
);

function PostThumb({ media }: { media: Comment["media"] }) {
  const [broken, setBroken] = useState(false);
  return media?.imageUrl && !broken
    // eslint-disable-next-line @next/next/no-img-element -- miniatura temporária do Instagram, sem otimização
    ? <img src={media.imageUrl} alt="Post comentado" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="h-20 w-20 shrink-0 rounded-xl object-cover" />
    : <span className="grid h-20 w-20 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-400 dark:bg-white/5"><ImageIcon className="h-6 w-6" /></span>;
}
