"use client";

import { useCallback, useEffect, useState } from "react";
import { AtSign, ChevronLeft, ChevronRight, ExternalLink, Heart, Images, MessageCircle } from "lucide-react";
import { api } from "@/components/brasil-points/shared";
import { EmptyState, Pagination } from "@/components/dashboard/DashboardKit";
import { EntityDialog } from "@/components/EntityDialog";
import { CommentCard, PostThumb, type CommentPage } from "@/components/instagram/CommentsTab";
import { InsightsNotice, metricRows } from "@/components/instagram/MediaKit";
import { compact, dateTime, errorText, type PostDetail } from "@/components/instagram/types";
import { LoadingSpinner } from "@/components/LoadingSpinner";

type Props = { id: string; username: string; refreshKey: number; onClose: () => void; onChange: () => void; onPrevious?: () => void; onNext?: () => void };

const arrow = "absolute top-1/2 z-10 grid h-10 w-10 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-white/90 text-[#051647] shadow-lg transition-colors hover:bg-white";

/** Post aberto: arquivo de um lado; legenda, números e comentários do outro. No celular, um embaixo do outro. */
export function PostDialog({ id, username, refreshKey, onClose, onChange, onPrevious, onNext }: Props) {
  const [post, setPost] = useState<PostDetail | null>(null);
  const [comments, setComments] = useState<CommentPage | null>(null);
  const [page, setPage] = useState(1);
  const [fileIndex, setFileIndex] = useState(0);
  const [error, setError] = useState("");

  const loadComments = useCallback(() => api<CommentPage>(`/api/instagram/comments?filter=all&post=${id}&page=${page}`), [id, page]);
  // Primeiro a Meta atualiza os comentários do post; só depois a lista é lida.
  useEffect(() => {
    let active = true;
    void api<PostDetail>(`/api/instagram/library/${id}`).then((data) => { if (active) { setPost(data); setError(""); } }).catch((reason) => { if (active) setError(errorText(reason)); });
    return () => { active = false; };
  }, [id, refreshKey]);
  useEffect(() => {
    if (!post) return;
    let active = true;
    void loadComments().then((data) => { if (active) setComments(data); }).catch((reason) => { if (active) setError(errorText(reason)); });
    return () => { active = false; };
  }, [post, loadComments]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Escrevendo uma resposta ou mexendo no vídeo, as teclas são do campo.
      if (event.target instanceof HTMLElement && event.target.closest("textarea, input, video")) return;
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowLeft") onPrevious?.();
      if (event.key === "ArrowRight") onNext?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onPrevious, onNext]);

  const files = post?.files ?? [];
  const file = files[Math.min(fileIndex, files.length - 1)];
  const metrics = metricRows(post?.insights ?? null);

  return (
    <EntityDialog
      titleId="instagram-post"
      title="Post do Instagram"
      description="Números e comentários do post"
      size="2xl"
      onClose={onClose}
      header={
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#051647] text-white dark:bg-[#C4D600] dark:text-[#051647]"><AtSign className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <p aria-hidden className="truncate text-sm font-bold text-slate-900 dark:text-white">{username || "Instagram"}</p>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">{post?.createdAt ? `Publicado em ${dateTime(post.createdAt)}` : "Carregando..."}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={onPrevious} disabled={!onPrevious} aria-label="Post anterior" title="Post anterior" className="grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-30 dark:text-slate-300 dark:hover:bg-white/10"><ChevronLeft className="h-5 w-5" /></button>
            <button type="button" onClick={onNext} disabled={!onNext} aria-label="Próximo post" title="Próximo post" className="grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-30 dark:text-slate-300 dark:hover:bg-white/10"><ChevronRight className="h-5 w-5" /></button>
            {post?.permalink && <a href={post.permalink} target="_blank" rel="noreferrer" title="Abrir no Instagram" aria-label="Abrir no Instagram" className="grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-[#002187] hover:bg-slate-100 dark:text-[#C4D600] dark:hover:bg-white/10"><ExternalLink className="h-4 w-4" /></a>}
          </div>
        </div>
      }
    >
      {!post ? (error ? <EmptyState icon={Images} title="Não foi possível abrir o post" text={error} /> : <div className="grid flex-1 place-items-center"><LoadingSpinner label="Carregando post e comentários..." /></div>) : (
        <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1 lg:flex-row lg:gap-0 lg:overflow-hidden lg:rounded-2xl lg:border lg:border-slate-200 dark:lg:border-slate-800">
          <div className="relative flex h-[55vh] shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[#051647] lg:h-auto lg:min-w-0 lg:flex-1 lg:rounded-none">
            {file?.video && file.url
              ? <video key={file.id} src={file.url} poster={file.poster ?? undefined} controls playsInline className="h-full w-full object-contain" />
              : <PostThumb key={file?.id} url={file?.url ?? file?.poster ?? null} className="h-full w-full object-contain!" />}
            {fileIndex > 0 && <button type="button" onClick={() => setFileIndex(fileIndex - 1)} aria-label="Arquivo anterior" className={`${arrow} left-3`}><ChevronLeft className="h-5 w-5" /></button>}
            {fileIndex < files.length - 1 && <button type="button" onClick={() => setFileIndex(fileIndex + 1)} aria-label="Próximo arquivo" className={`${arrow} right-3`}><ChevronRight className="h-5 w-5" /></button>}
            {files.length > 1 && <span className="absolute right-3 top-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-semibold tabular-nums text-white">{fileIndex + 1}/{files.length}</span>}
          </div>

          <div className="flex min-w-0 flex-col lg:min-h-0 lg:w-[420px] lg:shrink-0 lg:border-l lg:border-slate-200 xl:w-[460px] dark:lg:border-slate-800">
            <div className="shrink-0 space-y-2 border-b border-slate-200 pb-3 lg:px-4 lg:pt-3 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                {post.likeCount !== null && <span className="inline-flex items-center gap-1.5"><Heart className="h-4 w-4 text-[#F7915E]" />{compact(post.likeCount)} <span className="font-medium text-slate-500 dark:text-slate-400">curtidas</span></span>}
                {post.commentsCount !== null && <span className="inline-flex items-center gap-1.5"><MessageCircle className="h-4 w-4 text-[#002187] dark:text-[#C4D600]" />{compact(post.commentsCount)} <span className="font-medium text-slate-500 dark:text-slate-400">comentários</span></span>}
              </div>
              {metrics.length > 0 && (
                <dl className="grid grid-cols-3 gap-x-3 gap-y-1.5">
                  {metrics.map((row) => <div key={row.key} className="min-w-0"><dt className="truncate text-[11px] text-slate-500 dark:text-slate-400" title={row.label}>{row.label}</dt><dd className="text-sm font-bold tabular-nums text-slate-900 dark:text-white" title={row.value.toLocaleString("pt-BR")}>{compact(row.value)}</dd></div>)}
                </dl>
              )}
              {!post.insightsReady && <InsightsNotice />}
            </div>
            <div className="min-h-0 flex-1 lg:overflow-y-auto lg:px-4">
              {post.caption && <p className="whitespace-pre-wrap break-words border-b border-slate-100 py-3 text-sm leading-6 text-slate-700 dark:border-white/5 dark:text-slate-200"><strong className="font-bold text-slate-900 dark:text-white">{username}</strong> {post.caption}</p>}
              {post.moreComments && <p className="pt-3 text-xs text-slate-500 dark:text-slate-400">Este post tem muitos comentários: estão aqui os 500 primeiros que a Meta devolve.</p>}
              {error && <p role="alert" className="pt-3 text-xs text-red-600 dark:text-red-400">{error}</p>}
              {!comments ? !error && <div className="py-10"><LoadingSpinner label="Carregando comentários..." /></div>
                : comments.items.length === 0 ? <EmptyState icon={MessageCircle} title="Nenhum comentário" text="Nenhum cliente comentou neste post ainda." />
                : <div className="divide-y divide-slate-100 dark:divide-white/5">{comments.items.map((comment) => <CommentCard key={comment.id} flat comment={comment} showPost={false} onPost={() => undefined} onChanged={async () => { setComments(await loadComments()); onChange(); }} />)}</div>}
              {comments && comments.total > comments.pageSize && <Pagination page={page - 1} pageSize={comments.pageSize} total={comments.total} noun="comentários" onChange={(value) => setPage(value + 1)} />}
            </div>
          </div>
        </div>
      )}
    </EntityDialog>
  );
}
