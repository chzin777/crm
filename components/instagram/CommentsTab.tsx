"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, CheckCircle2, CornerDownRight, ExternalLink, Eye, EyeOff, ImageIcon, Images, Loader2, MessageCircle, MessageSquareReply, RotateCcw, Search, Send, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { api } from "@/components/brasil-points/shared";
import { EmptyState, Pagination } from "@/components/dashboard/DashboardKit";
import { CommentsDashboard } from "@/components/instagram/Dashboards";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useToast } from "@/components/ToastProvider";
import { dateTime, errorText, REFRESH_MS, type Comment, type CommentFilter, type Post } from "@/components/instagram/types";
import { initials, relativeTime } from "@/lib/chat/format";
import { byteLength, DIRECT_MAX_BYTES, PRIVATE_REPLY_MS } from "@/lib/instagram/payload";

type Action = "reply" | "direct" | "hide" | "show" | "done" | "reopen";
export type CommentPage = { total: number; pageSize: number; counts: Record<CommentFilter, number>; items: Comment[] };
const DONE: Record<Action, string> = { reply: "Resposta publicada", direct: "Direct enviado", hide: "Comentário ocultado", show: "Comentário visível de novo", done: "Marcado como tratado", reopen: "Voltou para pendentes" };
const FILTERS: { id: CommentFilter; label: string }[] = [{ id: "pending", label: "Pendentes" }, { id: "all", label: "Todos" }, { id: "hidden", label: "Ocultos" }];
const MAX_REPLY = 2200;

const AVATARS = ["bg-[#002187] text-white", "bg-[#F7915E] text-[#051647]", "bg-[#C4D600] text-[#051647]", "bg-[#051647] text-white dark:bg-white/15", "bg-sky-600 text-white"];
const avatarTone = (name: string) => AVATARS[[...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % AVATARS.length];

/** Comentários dos posts: posts à esquerda, conversa do post escolhido à direita. */
export function CommentsTab({ refreshKey, onChange }: { refreshKey: number; onChange: () => void }) {
  const [filter, setFilter] = useState<CommentFilter>("all");
  const router = useRouter();
  const [postId, setPostId] = useState("");
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [data, setData] = useState<({ key: string } & CommentPage) | null>(null);
  const [failed, setFailed] = useState(false);
  const key = new URLSearchParams({ filter, page: String(page), ...(postId ? { post: postId } : {}), ...(term ? { q: term } : {}) }).toString();

  useEffect(() => {
    const timer = setTimeout(() => { setTerm(search.trim()); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async (isActive: () => boolean = () => true) => {
    try {
      const [comments, list] = await Promise.all([api<CommentPage>(`/api/instagram/comments?${key}`), api<Post[]>("/api/instagram/posts")]);
      if (!isActive()) return;
      setData({ key, ...comments });
      setPosts(list);
      setFailed(false);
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
  }, [load, refreshKey]);

  const current = data?.key === key ? data : null;
  const counts = data?.counts;
  const post = posts?.find((item) => item.id === postId) ?? null;
  const choosePost = (id: string) => { setPostId(id); setPage(1); };
  const pendingTotal = posts?.reduce((sum, item) => sum + item.pending, 0) ?? 0;

  return (
    <div className="flex h-full min-h-0 flex-col border-t border-slate-200/80 md:flex-row dark:border-slate-800">
      <aside aria-label="Posts com comentários" className="flex shrink-0 flex-col border-slate-200/80 max-md:border-b md:w-[320px] md:border-r lg:w-[340px] 2xl:w-[360px] laptop:w-[300px] dark:border-slate-800">
        <h2 className="hidden px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500 md:block dark:text-slate-400">Posts</h2>
        <div className="no-scrollbar flex min-h-0 gap-1 overflow-x-auto p-1.5 md:flex-1 md:flex-col md:overflow-y-auto md:overflow-x-hidden">
          <PostButton active={!postId} onClick={() => choosePost("")} title="Todos os posts" subtitle={pendingTotal ? `${pendingTotal} ${pendingTotal === 1 ? "pendente" : "pendentes"}` : "Tudo em dia"} pending={0} thumb={<span className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-[#051647] text-white dark:bg-[#C4D600] dark:text-[#051647]"><Images className="h-5 w-5" /></span>} />
          {posts?.map((item) => (
            <PostButton key={item.id} active={postId === item.id} onClick={() => choosePost(item.id)} title={item.caption.split("\n")[0] || "Post sem legenda"} subtitle={`${item.total} ${item.total === 1 ? "comentário" : "comentários"}${item.createdAt ? ` · ${new Date(item.createdAt).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", timeZone: "America/Sao_Paulo" })}` : ""}`} pending={item.pending} thumb={<PostThumb key={item.imageUrl} url={item.imageUrl} className="h-12 w-12 rounded-lg" />} />
          ))}
        </div>
      </aside>

      <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-slate-50/70 dark:bg-[#051440]">
        <div className="shrink-0 space-y-2 border-b border-slate-200/80 bg-white px-3 py-2 xl:px-4 dark:border-slate-800 dark:bg-[#07194f]">
          {post && (
            <div className="flex min-w-0 items-center gap-2">
              <p title={post.caption} className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900 dark:text-white">{post.caption || "Post sem legenda"}</p>
              {post.permalink && <a href={post.permalink} target="_blank" rel="noreferrer" className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-xs font-semibold text-[#002187] hover:underline dark:text-[#C4D600]">Ver post<ExternalLink className="h-3.5 w-3.5" /></a>}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <div role="tablist" aria-label="Situação dos comentários" className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 dark:bg-white/[0.06]">
              {FILTERS.map(({ id, label }) => (
                <button key={id} type="button" role="tab" aria-selected={filter === id} onClick={() => { setFilter(id); setPage(1); }} className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors ${filter === id ? "bg-white text-[#051647] shadow-xs dark:bg-white/15 dark:text-white" : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"}`}>
                  {label}<span className="tabular-nums opacity-60">{counts?.[id] ?? ""}</span>
                </button>
              ))}
            </div>
            <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar comentário ou @usuário" aria-label="Buscar comentário" className="h-9 w-full rounded-lg border border-slate-200/60 bg-slate-100/60 pl-9 pr-8 text-sm outline-none focus:border-[#002187] focus:ring-1 focus:ring-[#002187]/30 dark:border-slate-700/60 dark:bg-slate-800/80! dark:text-white dark:focus:border-[#C4D600]" />
              {search && <button type="button" onClick={() => setSearch("")} aria-label="Limpar busca" className="absolute right-1.5 top-1/2 grid h-6 w-6 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white"><X className="h-3.5 w-3.5" /></button>}
            </div>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 xl:px-6">
          {/* Painel geral só sem post ou busca escolhidos: com filtro, a lista é o que importa. */}
          {!postId && !term && <div className="mx-auto mb-6 w-full max-w-6xl"><CommentsDashboard refreshKey={refreshKey} onOpenPost={(id) => router.push(`/instagram?aba=posts&post=${id}`)} /></div>}
          <div className="mx-auto w-full max-w-3xl space-y-3">
            {!current ? (failed ? <EmptyState icon={MessageCircle} title="Não foi possível carregar" text="Tentando de novo em instantes." /> : <div className="py-16"><LoadingSpinner label="Carregando comentários..." /></div>)
              : current.items.length === 0 ? <EmptyState icon={filter === "pending" && !term ? CheckCircle2 : MessageCircle} title={term ? "Nada encontrado" : filter === "pending" ? "Tudo respondido" : "Nenhum comentário"} text={term ? "Tente outra palavra ou outro filtro." : filter === "pending" ? "Comentários novos aparecem aqui sozinhos." : "Nada para mostrar neste filtro."} />
              : current.items.map((comment) => <CommentCard key={comment.id} comment={comment} showPost={!postId} onPost={() => choosePost(comment.mediaId)} onChanged={async () => { await load(); onChange(); }} />)}
            {current && (current.total > current.pageSize || page > 1) && <Pagination page={page - 1} pageSize={current.pageSize} total={current.total} noun="comentários" onChange={(value) => setPage(value + 1)} />}
          </div>
        </div>
      </section>
    </div>
  );
}

function PostButton({ active, onClick, title, subtitle, pending, thumb }: { active: boolean; onClick: () => void; title: string; subtitle: string; pending: number; thumb: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className={`relative flex shrink-0 cursor-pointer items-center gap-3 overflow-hidden rounded-xl px-2.5 py-2 text-left transition-colors max-md:w-56 ${active ? "bg-[#07163B]/[0.06] dark:bg-white/10" : "hover:bg-slate-100/70 dark:hover:bg-white/5"}`}>
      {active && <span aria-hidden className="absolute inset-y-2 left-0 w-1 rounded-full bg-[#07163B] dark:bg-[#C4D600]" />}
      {thumb}
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-sm ${pending ? "font-bold text-[#051647] dark:text-white" : "font-medium text-slate-800 dark:text-slate-100"}`}>{title}</span>
        <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{subtitle}</span>
      </span>
      {pending > 0 && <span title={`${pending} sem resposta`} className="grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full bg-[#C4D600] px-1 text-[10px] font-bold tabular-nums text-[#051647]">{pending}</span>}
    </button>
  );
}

const actionButton = "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-300 dark:hover:bg-white/10";

/** flat: sem moldura, para a coluna de comentários do post aberto. */
export function CommentCard({ comment, showPost, flat = false, onPost, onChanged }: { comment: Comment; showPost: boolean; flat?: boolean; onPost: () => void; onChanged: () => Promise<void> }) {
  const toast = useToast();
  const [mode, setMode] = useState<"reply" | "direct" | null>(null);
  const [text, setText] = useState("");
  const [running, setRunning] = useState<Action | null>(null);
  const [now] = useState(() => Date.now());
  const canReply = !comment.hidden;
  const canDirect = !comment.privateReplyText && now - new Date(comment.createdAt).getTime() < PRIVATE_REPLY_MS;
  const pending = !comment.handledAt && !comment.hidden;
  const name = comment.username ? `@${comment.username}` : "Usuário do Instagram";
  const tooLong = mode === "direct" ? byteLength(text.trim()) > DIRECT_MAX_BYTES : text.trim().length > MAX_REPLY;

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
  const canSend = Boolean(mode && text.trim() && !tooLong && !running);

  return (
    <article className={flat ? "py-3" : `rounded-2xl border bg-white p-4 shadow-xs dark:bg-[#07194f] ${pending ? "border-[#C4D600]" : "border-slate-200/80 dark:border-slate-800"}`}>
      <div className="flex gap-3">
        <span aria-hidden className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold ${avatarTone(comment.username)}`}>{initials(comment.username || "IG")}</span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            {comment.username
              ? <a href={`https://www.instagram.com/${encodeURIComponent(comment.username)}/`} target="_blank" rel="noreferrer" title="Abrir perfil no Instagram" className="min-w-0 cursor-pointer truncate text-sm font-semibold text-slate-900 hover:underline dark:text-white">{name}</a>
              : <span className="text-sm font-semibold text-slate-900 dark:text-white">{name}</span>}
            <time dateTime={comment.createdAt} title={dateTime(comment.createdAt)} className="text-xs text-slate-500 dark:text-slate-400">{relativeTime(comment.createdAt)}</time>
            {flat && pending && <span className="rounded-md bg-[#C4D600] px-1.5 py-0.5 text-[11px] font-semibold text-[#051647]">Pendente</span>}
            {comment.hidden && <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300"><EyeOff className="h-3 w-3" />Oculto</span>}
          </div>
          {comment.parentId && <p className="mt-1 flex min-w-0 items-center gap-1 text-xs text-slate-500 dark:text-slate-400"><CornerDownRight className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{comment.parent ? `Em resposta a @${comment.parent.username}: ${comment.parent.text}` : "Em resposta a outro comentário"}</span></p>}
          <p className={`mt-1 whitespace-pre-wrap break-words text-[15px] leading-6 ${comment.hidden ? "text-slate-400 dark:text-slate-500" : "text-slate-800 dark:text-slate-100"}`}>{comment.text || "(sem texto)"}</p>
        </div>
        {showPost && (
          <button type="button" onClick={onPost} title={comment.media?.caption || "Ver comentários deste post"} aria-label="Ver comentários deste post" className="h-14 w-14 shrink-0 cursor-pointer overflow-hidden rounded-lg transition-opacity hover:opacity-80">
            <PostThumb key={comment.media?.imageUrl} url={comment.media?.imageUrl ?? null} className="h-14 w-14" />
          </button>
        )}
      </div>

      {(comment.replyText || comment.privateReplyText) && (
        <div className="mt-3 space-y-2 border-l-2 border-slate-200 pl-4 sm:ml-[52px] dark:border-slate-700">
          {comment.replyText && <Answer icon={<MessageSquareReply className="h-3.5 w-3.5" />} label="Resposta pública" text={comment.replyText} by={comment.handledByName} />}
          {comment.privateReplyText && <Answer icon={<Send className="h-3.5 w-3.5" />} label="Enviado no direct" text={comment.privateReplyText} by={comment.handledByName} />}
        </div>
      )}

      {mode ? (
        <div className="mt-3 rounded-2xl border border-slate-200 focus-within:border-[#002187]/40 focus-within:ring-2 focus-within:ring-[#002187]/10 sm:ml-[52px] dark:border-slate-700 dark:focus-within:border-[#C4D600]/40">
          <textarea
            autoFocus rows={2} value={text} disabled={running !== null} onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !text.trim()) setMode(null);
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); if (canSend) void run(mode); }
            }}
            aria-label={mode === "reply" ? "Resposta pública" : "Mensagem no direct"} placeholder={mode === "reply" ? `Responder ${name} em público...` : `Mensagem no direct de ${name}...`}
            className="block min-h-[60px] w-full resize-y bg-transparent! px-3.5 py-2.5 text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-white"
          />
          <div className="flex flex-wrap items-center gap-2 px-2 pb-2">
            <div role="tablist" aria-label="Onde responder" className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 dark:bg-white/[0.06]">
              {([["reply", "Público", canReply], ["direct", "Direct", canDirect]] as const).map(([id, label, enabled]) => enabled && (
                <button key={id} type="button" role="tab" aria-selected={mode === id} onClick={() => setMode(id)} className={`h-7 cursor-pointer rounded-md px-2.5 text-xs font-semibold ${mode === id ? "bg-white text-[#051647] shadow-xs dark:bg-white/15 dark:text-white" : "text-slate-500 dark:text-slate-400"}`}>{label}</button>
              ))}
            </div>
            <span className={`min-w-0 flex-1 text-[11px] ${tooLong ? "font-semibold text-red-600 dark:text-red-400" : "text-slate-500 dark:text-slate-400"}`}>{tooLong ? "Texto longo demais" : mode === "reply" ? "Todos veem no post" : "Só uma mensagem por comentário"}</span>
            <button type="button" onClick={() => { setMode(null); setText(""); }} disabled={running !== null} className={actionButton}>Cancelar</button>
            <button type="button" disabled={!canSend} onClick={() => void run(mode)} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#C4D600] px-3 text-xs font-semibold text-[#051647] hover:bg-[#b3c400] disabled:cursor-not-allowed disabled:opacity-50">
              {running === mode ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}{mode === "reply" ? "Publicar" : "Enviar"}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-1 sm:ml-[42px]">
          {canReply && <button type="button" onClick={() => setMode("reply")} className={`${actionButton} text-[#002187] dark:text-[#C4D600]`}><MessageSquareReply className="h-4 w-4" />Responder</button>}
          {canDirect && <button type="button" onClick={() => setMode("direct")} className={actionButton}><Send className="h-4 w-4" />Direct</button>}
          <button type="button" disabled={running !== null} onClick={() => void run(comment.hidden ? "show" : "hide")} className={actionButton}>{comment.hidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}{comment.hidden ? "Mostrar" : "Ocultar"}</button>
          <button type="button" disabled={running !== null} onClick={() => void run(comment.handledAt ? "reopen" : "done")} className={`${actionButton} sm:ml-auto`}>{comment.handledAt ? <RotateCcw className="h-4 w-4" /> : <Check className="h-4 w-4" />}{comment.handledAt ? "Voltar para pendentes" : "Marcar como tratado"}</button>
        </div>
      )}
    </article>
  );
}

const Answer = ({ icon, label, text, by }: { icon: React.ReactNode; label: string; text: string; by: string | null }) => (
  <div className="min-w-0">
    <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">{icon}{label}{by ? ` · ${by}` : ""}</p>
    <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-slate-700 dark:text-slate-200">{text}</p>
  </div>
);

export function PostThumb({ url, className }: { url: string | null; className: string }) {
  const [broken, setBroken] = useState(false);
  return url && !broken
    // eslint-disable-next-line @next/next/no-img-element -- miniatura temporária do Instagram, sem otimização
    ? <img src={url} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={`${className} shrink-0 object-cover`} />
    : <span className={`${className} grid shrink-0 place-items-center bg-slate-100 text-slate-400 dark:bg-white/5`}><ImageIcon className="h-5 w-5" /></span>;
}
