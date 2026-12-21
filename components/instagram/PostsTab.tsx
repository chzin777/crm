"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clapperboard, Eye, Heart, Images, Loader2, MapPin, MessageCircle } from "lucide-react";
import { api, ghostButton } from "@/components/brasil-points/shared";
import { EmptyState } from "@/components/dashboard/DashboardKit";
import { PostThumb } from "@/components/instagram/CommentsTab";
import { InsightsNotice, Metric, metricRows } from "@/components/instagram/MediaKit";
import { PostDialog } from "@/components/instagram/PostDialog";
import { compact, dateTime, errorText, type MediaItem, type Overview } from "@/components/instagram/types";
import { LoadingSpinner } from "@/components/LoadingSpinner";

type Library = { insights: boolean; next: string | null; items: MediaItem[] };

const LIST_PATH = "/instagram?aba=posts";
const postPath = (id: string) => `${LIST_PATH}&post=${id}`;

/** Todos os posts da conta; ?post= abre um deles em modal, com números e comentários. */
export function PostsTab({ postId, username, refreshKey, onChange }: { postId: string | null; username: string; refreshKey: number; onChange: () => void }) {
  const router = useRouter();
  const [library, setLibrary] = useState<Library | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    let active = true;
    void api<Library>("/api/instagram/library").then((data) => { if (active) { setLibrary(data); setError(""); } }).catch((reason) => { if (active) setError(errorText(reason)); });
    void api<Overview>("/api/instagram/overview").then((data) => { if (active) setOverview(data); }).catch(() => undefined);
    return () => { active = false; };
  }, [refreshKey]);

  const loadMore = async () => {
    if (!library?.next) return;
    setLoadingMore(true);
    try {
      const page = await api<Library>(`/api/instagram/library?after=${encodeURIComponent(library.next)}`);
      setLibrary((current) => current && { ...page, items: [...current.items, ...page.items.filter((item) => !current.items.some((old) => old.id === item.id))] });
      setError("");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setLoadingMore(false);
    }
  };

  const close = useCallback(() => router.push(LIST_PATH, { scroll: false }), [router]);
  const position = library && postId ? library.items.findIndex((item) => item.id === postId) : -1;
  // Troca de post dentro do modal sem encher o histórico: "voltar" do navegador fecha o modal.
  const goTo = (item: MediaItem | undefined) => (item ? () => router.replace(postPath(item.id), { scroll: false }) : undefined);

  return (
    <div className="h-full min-h-0 border-t border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-[#051440]">
      {postId && (
        <PostDialog
          key={postId} id={postId} username={username} refreshKey={refreshKey} onClose={close} onChange={onChange}
          onPrevious={goTo(position > 0 ? library?.items[position - 1] : undefined)}
          onNext={goTo(position >= 0 ? library?.items[position + 1] : undefined)}
        />
      )}
      <div className="h-full overflow-y-auto px-3 py-4 xl:px-6">
        <div className="mx-auto w-full max-w-7xl space-y-4">
          {overview && <OverviewPanel data={overview} />}
          {library && !library.insights && <InsightsNotice />}
          {!library ? (error ? <EmptyState icon={Images} title="Não foi possível carregar os posts" text={error} /> : <div className="py-16"><LoadingSpinner label="Carregando posts..." /></div>)
            : library.items.length === 0 ? <EmptyState icon={Images} title="Nenhum post" text="A conta ainda não publicou nada." />
            : (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
                {library.items.map((item) => <li key={item.id} className="min-w-0"><PostCard item={item} /></li>)}
              </ul>
            )}
          {library && error && <p role="alert" className="text-center text-xs text-red-600 dark:text-red-400">{error}</p>}
          {library?.next && <div className="flex justify-center"><button type="button" onClick={() => void loadMore()} disabled={loadingMore} className={ghostButton}>{loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}Carregar posts mais antigos</button></div>}
        </div>
      </div>
    </div>
  );
}

function OverviewPanel({ data }: { data: Overview }) {
  const totals = metricRows(data.totals);
  return (
    <section aria-label="Resumo da conta" className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {data.followers !== null && <Metric label="Seguidores" value={data.followers} />}
        {data.posts !== null && <Metric label="Posts publicados" value={data.posts} />}
        {totals.map((row) => <Metric key={row.key} label={`${row.label} (${data.days} dias)`} value={row.value} />)}
      </div>
      {data.cities.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          <Regions title="Seguidores por estado" rows={data.states} />
          <Regions title="Seguidores por cidade" rows={data.cities} />
        </div>
      )}
    </section>
  );
}

function Regions({ title, rows }: { title: string; rows: { name: string; value: number }[] }) {
  const top = rows[0]?.value || 1;
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-[#07194f]">
      <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300"><MapPin className="h-3.5 w-3.5" />{title}</h3>
      <ul className="space-y-1.5">
        {rows.slice(0, 5).map((row) => (
          <li key={row.name} className="text-xs">
            <div className="flex justify-between gap-2"><span className="truncate text-slate-700 dark:text-slate-200">{row.name}</span><span className="font-semibold tabular-nums text-slate-900 dark:text-white">{compact(row.value)}</span></div>
            <div className="mt-0.5 h-1.5 rounded-full bg-slate-100 dark:bg-white/10"><div className="h-full rounded-full bg-[#002187] dark:bg-[#C4D600]" style={{ width: `${Math.max(2, (row.value / top) * 100)}%` }} /></div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PostCard({ item }: { item: MediaItem }) {
  const views = item.insights?.views;
  const Kind = item.mediaType === "VIDEO" ? Clapperboard : item.mediaType === "CAROUSEL_ALBUM" ? Images : null;
  return (
    <Link href={postPath(item.id)} scroll={false} className="group block cursor-pointer overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-[#07194f]">
      <div className="relative overflow-hidden">
        <PostThumb key={item.imageUrl} url={item.imageUrl} className="aspect-[4/5] w-full" />
        {Kind && <span className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-lg bg-[#051647]/70 text-white"><Kind className="h-4 w-4" /></span>}
      </div>
      <div className="p-3">
        <p title={item.caption} className="truncate text-sm font-semibold text-slate-900 dark:text-white">{item.caption.split("\n")[0] || "Post sem legenda"}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">{item.createdAt ? dateTime(item.createdAt) : ""}</p>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
          {item.likeCount !== null && <span title="Curtidas" className="inline-flex items-center gap-1"><Heart className="h-3.5 w-3.5" />{compact(item.likeCount)}</span>}
          {item.commentsCount !== null && <span title="Comentários" className="inline-flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" />{compact(item.commentsCount)}</span>}
          {views !== undefined && <span title="Visualizações" className="inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5" />{compact(views)}</span>}
        </div>
      </div>
    </Link>
  );
}
