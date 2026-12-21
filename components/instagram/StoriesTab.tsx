"use client";

import { useEffect, useState } from "react";
import { CircleDashed, ExternalLink, Eye, MessageSquareReply, Users } from "lucide-react";
import { api } from "@/components/brasil-points/shared";
import { EmptyState } from "@/components/dashboard/DashboardKit";
import { EntityDialog } from "@/components/EntityDialog";
import { PostThumb } from "@/components/instagram/CommentsTab";
import { StoriesDashboard } from "@/components/instagram/Dashboards";
import { Metric, metricRows } from "@/components/instagram/MediaKit";
import { compact, dateTime, errorText, type StoryItem } from "@/components/instagram/types";
import { LoadingSpinner } from "@/components/LoadingSpinner";

/** Stories no ar e os encerrados, que o CRM guarda com os últimos números. */
export function StoriesTab({ refreshKey }: { refreshKey: number }) {
  const [data, setData] = useState<{ insights: boolean; items: StoryItem[] } | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<StoryItem | null>(null);

  useEffect(() => {
    let active = true;
    void api<{ insights: boolean; items: StoryItem[] }>("/api/instagram/stories").then((value) => { if (active) { setData(value); setError(""); } }).catch((reason) => { if (active) setError(errorText(reason)); });
    return () => { active = false; };
  }, [refreshKey]);

  const live = data?.items.filter((item) => item.live) ?? [];
  const ended = data?.items.filter((item) => !item.live) ?? [];
  return (
    <div className="h-full overflow-y-auto border-t border-slate-200/80 bg-slate-50/70 px-3 py-4 xl:px-6 dark:border-slate-800 dark:bg-[#051440]">
      <div className="mx-auto w-full max-w-7xl space-y-5">
        {error && data && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        {!data ? (error ? <EmptyState icon={CircleDashed} title="Não foi possível carregar os stories" text={error} /> : <div className="py-16"><LoadingSpinner label="Carregando stories..." /></div>) : (
          <>
            <StoriesDashboard refreshKey={refreshKey} insights={data.insights} />
            <Section title="No ar agora" items={live} empty="Nenhum story no ar." onOpen={setOpen} />
            {ended.length > 0 && <Section title="Encerrados" items={ended} empty="" onOpen={setOpen} />}
          </>
        )}
      </div>
      {open && (
        <EntityDialog titleId="instagram-story" title="Story" description={open.createdAt ? `Publicado em ${dateTime(open.createdAt)}` : "Números do story"} onClose={() => setOpen(null)} size="center">
          <div className="space-y-3">
            {open.fileUrl && open.mediaType === "VIDEO"
              ? <video src={open.fileUrl} poster={open.imageUrl ?? undefined} controls playsInline className="mx-auto max-h-[55vh] rounded-xl" />
              : <PostThumb url={open.fileUrl ?? open.imageUrl} className="mx-auto max-h-[55vh] min-h-32 rounded-xl object-contain!" />}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{metricRows(open.insights).map((row) => <Metric key={row.key} label={row.label} value={row.value} />)}</div>
            <p className="text-xs text-slate-500 dark:text-slate-400">{open.insights ? "A Meta não separa as curtidas do story: elas entram em Interações. " : "Ainda sem números da Meta para este story. "}O texto das respostas chega na aba Directs.</p>
            {open.live && open.permalink && <a href={open.permalink} target="_blank" rel="noreferrer" className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#002187] hover:underline dark:text-[#C4D600]">Abrir no Instagram<ExternalLink className="h-3.5 w-3.5" /></a>}
          </div>
        </EntityDialog>
      )}
    </div>
  );
}

function Section({ title, items, empty, onOpen }: { title: string; items: StoryItem[]; empty: string; onOpen: (item: StoryItem) => void }) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-bold text-slate-900 dark:text-white">{title} <span className="font-medium text-slate-500 dark:text-slate-400">({items.length})</span></h2>
      {items.length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">{empty}</p> : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-8">
          {items.map((item) => (
            <li key={item.id} className="min-w-0">
              <button type="button" onClick={() => onOpen(item)} className="block w-full cursor-pointer overflow-hidden rounded-2xl border border-slate-200/80 bg-white text-left shadow-xs transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-[#07194f]">
                <PostThumb key={item.imageUrl} url={item.imageUrl} className="aspect-[9/16] w-full" />
                <span className="block space-y-1 p-2.5">
                  <span className="block truncate text-xs font-semibold text-slate-900 dark:text-white">{item.createdAt ? dateTime(item.createdAt) : "Story"}</span>
                  {item.insights && (
                    <span className="flex flex-wrap gap-x-2.5 gap-y-1 text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                      {([["views", "Visualizações", Eye], ["reach", "Alcance", Users], ["replies", "Respostas", MessageSquareReply]] as const).map(([key, label, Icon]) => item.insights?.[key] !== undefined && <span key={key} title={label} className="inline-flex items-center gap-1"><Icon className="h-3.5 w-3.5" />{compact(item.insights[key])}</span>)}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
