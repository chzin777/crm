"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, CircleDashed, Clock3, Eye, EyeOff, Frown, Heart, Images, MapPin, MessageCircle, MessageSquareReply, MessagesSquare, Smile, Sparkles, TrendingUp, Trophy, Users } from "lucide-react";
import { api } from "@/components/brasil-points/shared";
import { cardClass, chartTheme, ChartTooltip, DeltaPill, KpiCard, KpiSkeleton, PanelHeader, SegmentedControl, Sparkline, TONES } from "@/components/dashboard/DashboardKit";
import { PostThumb } from "@/components/instagram/CommentsTab";
import { InsightsNotice } from "@/components/instagram/MediaKit";
import { compact, errorText, type MediaItem } from "@/components/instagram/types";
import type { Sentiment } from "@/lib/instagram/analytics";

type Series = { day: string; value: number }[];
type CommentsData = {
  days: number; pendingNow: number; analyzing: number | null;
  current: CommentSummary; previous: CommentSummary;
  series: Series; negativeSeries: Series;
  terms: { words: { word: string; count: number }[]; emojis: { emoji: string; count: number }[] };
  topPeople: { username: string; count: number }[];
  negatives: { id: string; mediaId: string; username: string; text: string; createdAt: string; answered: boolean; hidden: boolean }[];
};
type CommentSummary = { total: number; answered: number; answeredRate: number | null; medianMinutes: number | null; rated: number; negative: number; negativeRate: number | null; sentiments: Record<Sentiment, number> };
type PostSummary = { posts: number; likes: number; comments: number; views: number | null; likesPerPost: number | null; engagement: number | null };
type PostsData = {
  days: number; followers: number | null; insights: boolean; totals: Record<string, number>; states: { name: string; value: number }[]; cities: { name: string; value: number }[];
  current: PostSummary; previous: PostSummary; likesSeries: Series; commentsSeries: Series;
  formats: { name: string; posts: number; likes: number; comments: number; likesPerPost: number }[]; top: MediaItem[];
};
type StorySummary = { stories: number; views: number | null; reach: number | null; replies: number | null; interactions: number | null; viewsPerStory: number | null };
type StoriesData = { days: number; current: StorySummary; previous: StorySummary; series: Series; viewsSeries: Series };

const PERIOD_OPTIONS = [{ value: 7, label: "7 dias" }, { value: 30, label: "30 dias" }, { value: 90, label: "90 dias" }];
const number = (value: number | null, digits = 0) => (value === null ? "—" : value.toLocaleString("pt-BR", { maximumFractionDigits: digits }));
const percent = (value: number | null) => (value === null ? "—" : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);
const duration = (minutes: number | null) => (minutes === null ? "—" : minutes < 60 ? `${Math.round(minutes)} min` : minutes < 1440 ? `${(minutes / 60).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} h` : `${(minutes / 1440).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} dias`);
const dayLabel = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const values = (series: Series) => series.map((point) => point.value);
const versus = (days: number) => `vs. ${days} dias anteriores`;

/** Carrega um painel e guarda o período escolhido. */
function useDashboard<T>(panel: string, refreshKey: number) {
  const [days, setDays] = useState(30);
  const [state, setState] = useState<{ key: string; data: T | null; error: string }>({ key: "", data: null, error: "" });
  const key = `${panel}:${days}:${refreshKey}`;
  useEffect(() => {
    let active = true;
    void api<T>(`/api/instagram/dashboard?painel=${panel}&dias=${days}`)
      .then((data) => { if (active) setState({ key, data, error: "" }); })
      .catch((reason) => { if (active) setState((current) => ({ key, data: current.data, error: errorText(reason) })); });
    return () => { active = false; };
  }, [panel, days, key]);
  return { days, setDays, data: state.data, error: state.error, loading: state.key !== key };
}

function Frame({ icon, title, subtitle, days, setDays, loading, error, children }: { icon: React.ElementType; title: string; subtitle: string; days: number; setDays: (days: number) => void; loading: boolean; error: string; children: ReactNode }) {
  return (
    <section aria-label={title} className={`space-y-4 transition-opacity ${loading ? "opacity-70" : ""}`}>
      <PanelHeader icon={icon} title={title} subtitle={subtitle} tone="indigo">
        <SegmentedControl label="Período" value={days} options={PERIOD_OPTIONS} onChange={setDays} />
      </PanelHeader>
      {error && <p role="alert" className="-mt-3 text-xs text-red-600 dark:text-red-400">{error}</p>}
      {children}
    </section>
  );
}

const Skeletons = ({ count = 4 }: { count?: number }) => <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{Array.from({ length: count }, (_, index) => <KpiSkeleton key={index} />)}</div>;

function Card({ title, icon: Icon, children, className = "" }: { title: string; icon: React.ElementType; children: ReactNode; className?: string }) {
  return (
    <section className={`${cardClass} min-w-0 p-4 sm:p-5 ${className}`}>
      <h3 className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-slate-700 dark:text-slate-200"><Icon className="h-4 w-4 text-[#002187] dark:text-[#C4D600]" />{title}</h3>
      {children}
    </section>
  );
}

/** Série diária em área, com uma segunda série opcional por cima. */
function DailyChart({ series, name, color, second }: { series: Series; name: string; color: string; second?: { series: Series; name: string; color: string } }) {
  const theme = chartTheme(false);
  const data = series.map((point, index) => ({ day: dayLabel(point.day), value: point.value, second: second?.series[index]?.value ?? 0 }));
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
          <defs>
            <linearGradient id={`fill-${name}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={0.3} /><stop offset="100%" stopColor={color} stopOpacity={0} /></linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={theme.grid} />
          <XAxis dataKey="day" tick={{ fill: theme.tick, fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={24} />
          <YAxis allowDecimals={false} tick={{ fill: theme.tick, fontSize: 11 }} tickLine={false} axisLine={false} width={44} />
          <Tooltip cursor={{ stroke: theme.cursor }} content={<ChartTooltip />} />
          <Area type="monotone" dataKey="value" name={name} stroke={color} strokeWidth={2} fill={`url(#fill-${name})`} />
          {second && <Area type="monotone" dataKey="second" name={second.name} stroke={second.color} strokeWidth={2} fill="transparent" />}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Comentários                                                         */
/* ------------------------------------------------------------------ */

const SENTIMENT_STYLE: Record<Sentiment, { label: string; bar: string; text: string }> = {
  positivo: { label: "Positivos", bar: "bg-[#C4D600]", text: "text-[#5b6400] dark:text-[#C4D600]" },
  neutro: { label: "Neutros", bar: "bg-slate-300 dark:bg-white/25", text: "text-slate-600 dark:text-slate-300" },
  negativo: { label: "Negativos", bar: "bg-[#F7915E]", text: "text-[#b4501d] dark:text-[#F7915E]" },
};

export function CommentsDashboard({ refreshKey, onOpenPost }: { refreshKey: number; onOpenPost: (mediaId: string) => void }) {
  const { days, setDays, data, error, loading } = useDashboard<CommentsData>("comentarios", refreshKey);
  return (
    <Frame icon={BarChart3} title="Painel dos comentários" subtitle="Volume, respostas e humor dos clientes nos posts" days={days} setDays={setDays} loading={loading} error={error}>
      {!data ? <Skeletons /> : <CommentsBody data={data} onOpenPost={onOpenPost} />}
    </Frame>
  );
}

function CommentsBody({ data, onOpenPost }: { data: CommentsData; onOpenPost: (mediaId: string) => void }) {
  const { current, previous, days } = data;
  const words = data.terms.words;
  const top = words[0]?.count ?? 1;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <KpiCard icon={MessagesSquare} label="Comentários" value={number(current.total)} hint="Comentários de clientes nos posts no período" tone="indigo" delta={<DeltaPill value={current.total} previous={previous.total} suffix={versus(days)} />}>
          <Sparkline data={values(data.series)} tone="indigo" isDark={false} />
        </KpiCard>
        <KpiCard icon={MessageSquareReply} label="Respondidos" value={percent(current.answeredRate)} hint="Comentários do período com resposta pública ou no direct" tone="emerald" delta={<DeltaPill value={current.answeredRate} previous={previous.answeredRate} points suffix={versus(days)} />} meta={<>{number(current.answered)} de {number(current.total)} · <strong>{data.pendingNow}</strong> pendentes agora</>} />
        <KpiCard icon={Clock3} label="Tempo de resposta" value={duration(current.medianMinutes)} hint="Mediana do tempo entre o comentário e a resposta da loja" tone="sky" delta={<DeltaPill value={current.medianMinutes} previous={previous.medianMinutes} lowerIsBetter suffix={versus(days)} />} meta="Metade das respostas sai até este tempo" />
        <KpiCard icon={Frown} label="Negativos" value={percent(current.negativeRate)} hint="Parte dos comentários analisados que é reclamação ou crítica" tone="rose" delta={<DeltaPill value={current.negativeRate} previous={previous.negativeRate} points lowerIsBetter suffix={versus(days)} />} meta={<>{number(current.negative)} comentários{data.analyzing ? ` · ${data.analyzing} em análise` : ""}</>}>
          <Sparkline data={values(data.negativeSeries)} tone="rose" isDark={false} />
        </KpiCard>
      </div>

      <div className="grid gap-3 xl:grid-cols-3">
        <Card title="Comentários por dia" icon={TrendingUp} className="xl:col-span-2">
          <DailyChart series={data.series} name="Comentários" color={TONES.indigo.stroke} second={{ series: data.negativeSeries, name: "Negativos", color: "#F7915E" }} />
        </Card>
        <Card title="Humor dos clientes" icon={Smile}>
          {current.rated === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">{data.analyzing === null ? "Análise por IA desligada no servidor." : "Os comentários do período ainda estão sendo analisados."}</p> : (
            <div className="space-y-4">
              <div className="flex h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-white/5">
                {(Object.keys(SENTIMENT_STYLE) as Sentiment[]).map((key) => current.sentiments[key] > 0 && <span key={key} className={SENTIMENT_STYLE[key].bar} style={{ width: `${(current.sentiments[key] / current.rated) * 100}%` }} title={`${SENTIMENT_STYLE[key].label}: ${current.sentiments[key]}`} />)}
              </div>
              <ul className="space-y-2">
                {(Object.keys(SENTIMENT_STYLE) as Sentiment[]).map((key) => (
                  <li key={key} className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300"><span className={`h-2.5 w-2.5 rounded-full ${SENTIMENT_STYLE[key].bar}`} />{SENTIMENT_STYLE[key].label}</span>
                    <span className={`font-semibold tabular-nums ${SENTIMENT_STYLE[key].text}`}>{current.sentiments[key]} <span className="font-normal text-slate-400">({percent((current.sentiments[key] / current.rated) * 100)})</span></span>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] text-slate-400 dark:text-slate-500">Análise feita por IA em {current.rated} comentários.</p>
            </div>
          )}
        </Card>
      </div>

      <div className="grid gap-3 xl:grid-cols-3">
        <Card title="Palavras mais ditas" icon={Sparkles} className="xl:col-span-2">
          {words.length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">Sem comentários com texto no período.</p> : (
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
              {words.map((item) => {
                const weight = item.count / top;
                return <span key={item.word} title={`${item.count} comentários`} className="font-semibold leading-none text-[#051647] dark:text-white" style={{ fontSize: `${0.8 + weight * 1.1}rem`, opacity: 0.45 + weight * 0.55 }}>{item.word}<sup className="ml-0.5 text-[10px] font-medium text-slate-400">{item.count}</sup></span>;
              })}
            </div>
          )}
          {data.terms.emojis.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-white/5">
              {data.terms.emojis.map((item) => <span key={item.emoji} className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-sm dark:bg-white/5"><span aria-hidden>{item.emoji}</span><span className="text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">{item.count}</span></span>)}
            </div>
          )}
        </Card>
        <Card title="Quem mais comenta" icon={Users}>
          {data.topPeople.length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">Ninguém comentou no período.</p> : (
            <ol className="space-y-2.5">
              {data.topPeople.map((person, index) => (
                <li key={person.username} className="flex items-center gap-3 text-sm">
                  <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold ${index === 0 ? "bg-[#C4D600] text-[#051647]" : "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-300"}`}>{index + 1}</span>
                  <a href={`https://www.instagram.com/${encodeURIComponent(person.username)}/`} target="_blank" rel="noreferrer" className="min-w-0 flex-1 cursor-pointer truncate font-medium text-slate-800 hover:underline dark:text-slate-100">@{person.username}</a>
                  <span className="font-semibold tabular-nums text-slate-600 dark:text-slate-300">{person.count}</span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>

      {data.negatives.length > 0 && (
        <Card title="Comentários negativos mais recentes" icon={Frown}>
          <ul className="grid gap-2 md:grid-cols-2">
            {data.negatives.map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => onOpenPost(item.mediaId)} className="flex w-full cursor-pointer items-start gap-3 rounded-xl border border-[#F7915E]/40 bg-[#F7915E]/5 p-3 text-left transition-colors hover:bg-[#F7915E]/10">
                  <Frown className="mt-0.5 h-4 w-4 shrink-0 text-[#F7915E]" />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 text-xs"><strong className="text-slate-900 dark:text-white">@{item.username || "cliente"}</strong>{item.answered ? <span className="text-emerald-600 dark:text-emerald-300">Respondido</span> : item.hidden ? <span className="inline-flex items-center gap-1 text-slate-500"><EyeOff className="h-3 w-3" />Oculto</span> : <span className="font-semibold text-[#b4501d] dark:text-[#F7915E]">Sem resposta</span>}</span>
                    <span className="mt-0.5 line-clamp-2 block break-words text-sm text-slate-700 dark:text-slate-200">{item.text}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Posts                                                               */
/* ------------------------------------------------------------------ */

export function PostsDashboard({ refreshKey, postHref }: { refreshKey: number; postHref: (id: string) => string }) {
  const { days, setDays, data, error, loading } = useDashboard<PostsData>("posts", refreshKey);
  return (
    <Frame icon={BarChart3} title="Painel dos posts" subtitle="Curtidas, comentários e engajamento do que foi publicado no período" days={days} setDays={setDays} loading={loading} error={error}>
      {!data ? <Skeletons count={4} /> : <PostsBody data={data} postHref={postHref} />}
    </Frame>
  );
}

function PostsBody({ data, postHref }: { data: PostsData; postHref: (id: string) => string }) {
  const { current, previous, days } = data;
  const theme = chartTheme(false);
  const daily = data.likesSeries.map((point, index) => ({ day: dayLabel(point.day), likes: point.value, comments: data.commentsSeries[index]?.value ?? 0 }));
  const bestFormat = data.formats[0]?.likesPerPost || 1;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <KpiCard icon={Heart} label="Curtidas" value={compact(current.likes)} hint="Curtidas dos posts publicados no período" tone="rose" delta={<DeltaPill value={current.likes} previous={previous.likes} suffix={versus(days)} />} meta={<>{number(current.likesPerPost)} por post em média</>}>
          <Sparkline data={values(data.likesSeries)} tone="rose" isDark={false} />
        </KpiCard>
        <KpiCard icon={MessageCircle} label="Comentários" value={compact(current.comments)} hint="Comentários dos posts publicados no período (inclui as respostas da loja)" tone="indigo" delta={<DeltaPill value={current.comments} previous={previous.comments} suffix={versus(days)} />}>
          <Sparkline data={values(data.commentsSeries)} tone="indigo" isDark={false} />
        </KpiCard>
        <KpiCard icon={TrendingUp} label="Engajamento por post" value={percent(current.engagement)} hint="(Curtidas + comentários) por post, sobre o total de seguidores" tone="emerald" delta={<DeltaPill value={current.engagement} previous={previous.engagement} points suffix={versus(days)} />} meta={data.followers ? <>{compact(data.followers)} seguidores</> : undefined} />
        <KpiCard icon={current.views === null ? Images : Eye} label={current.views === null ? "Posts publicados" : "Visualizações"} value={current.views === null ? number(current.posts) : compact(current.views)} hint={current.views === null ? "Posts publicados no período" : "Visualizações dos posts publicados no período"} tone="violet" delta={current.views === null ? <DeltaPill value={current.posts} previous={previous.posts} suffix={versus(days)} /> : <DeltaPill value={current.views} previous={previous.views} suffix={versus(days)} />} meta={current.views === null ? "Visualizações após liberar as métricas" : <>{number(current.posts)} posts</>} />
      </div>
      {!data.insights && <InsightsNotice />}

      <div className="grid gap-3 xl:grid-cols-3">
        <Card title="Curtidas e comentários por dia de publicação" icon={TrendingUp} className="xl:col-span-2">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={daily} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={theme.grid} />
                <XAxis dataKey="day" tick={{ fill: theme.tick, fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={24} />
                <YAxis allowDecimals={false} tick={{ fill: theme.tick, fontSize: 11 }} tickLine={false} axisLine={false} width={44} />
                <Tooltip cursor={{ fill: theme.cursor }} content={<ChartTooltip />} />
                <Bar dataKey="likes" name="Curtidas" fill="#002187" radius={[4, 4, 0, 0]} />
                <Bar dataKey="comments" name="Comentários" fill="#C4D600" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Qual formato rende mais" icon={Images}>
          {data.formats.length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">Nenhum post no período.</p> : (
            <ul className="space-y-3">
              {data.formats.map((format) => (
                <li key={format.name} className="text-sm">
                  <div className="flex items-center justify-between gap-2"><span className="font-semibold text-slate-800 dark:text-slate-100">{format.name} <span className="font-normal text-slate-400">· {format.posts} posts</span></span><span className="font-semibold tabular-nums text-slate-900 dark:text-white">{number(format.likesPerPost)} <span className="text-xs font-normal text-slate-400">curtidas/post</span></span></div>
                  <div className="mt-1 h-2 rounded-full bg-slate-100 dark:bg-white/10"><div className="h-full rounded-full bg-[#002187] dark:bg-[#C4D600]" style={{ width: `${Math.max(3, (format.likesPerPost / bestFormat) * 100)}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid gap-3 xl:grid-cols-3">
        <Card title="Melhores posts do período" icon={Trophy} className="xl:col-span-2">
          {data.top.length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">Nenhum post no período.</p> : (
            <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {data.top.map((post, index) => (
                <li key={post.id} className="min-w-0">
                  <Link href={postHref(post.id)} scroll={false} className="group block cursor-pointer">
                    <div className="relative overflow-hidden rounded-xl">
                      <PostThumb key={post.imageUrl} url={post.imageUrl} className="aspect-square w-full transition-transform group-hover:scale-105" />
                      <span className={`absolute left-2 top-2 grid h-6 w-6 place-items-center rounded-full text-[11px] font-bold shadow ${index === 0 ? "bg-[#C4D600] text-[#051647]" : "bg-white text-[#051647]"}`}>{index + 1}</span>
                    </div>
                    <p className="mt-1.5 flex gap-3 text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200"><span className="inline-flex items-center gap-1"><Heart className="h-3.5 w-3.5 text-[#F7915E]" />{compact(post.likeCount ?? 0)}</span><span className="inline-flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" />{compact(post.commentsCount ?? 0)}</span></p>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </Card>
        <Card title="Seguidores por estado" icon={MapPin}>
          {data.states.length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">A região dos seguidores aparece quando o token tiver a permissão de métricas.</p> : (
            <ul className="space-y-2">
              {data.states.slice(0, 6).map((row) => (
                <li key={row.name} className="text-xs">
                  <div className="flex justify-between gap-2"><span className="truncate text-slate-700 dark:text-slate-200">{row.name}</span><span className="font-semibold tabular-nums text-slate-900 dark:text-white">{compact(row.value)}</span></div>
                  <div className="mt-0.5 h-1.5 rounded-full bg-slate-100 dark:bg-white/10"><div className="h-full rounded-full bg-[#002187] dark:bg-[#C4D600]" style={{ width: `${Math.max(2, (row.value / (data.states[0]?.value || 1)) * 100)}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Stories                                                             */
/* ------------------------------------------------------------------ */

export function StoriesDashboard({ refreshKey, insights }: { refreshKey: number; insights: boolean }) {
  const { days, setDays, data, error, loading } = useDashboard<StoriesData>("stories", refreshKey);
  return (
    <Frame icon={BarChart3} title="Painel dos stories" subtitle="Stories publicados e o alcance de cada um (guardados a partir de 21/12)" days={days} setDays={setDays} loading={loading} error={error}>
      {!data ? <Skeletons /> : (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <KpiCard icon={CircleDashed} label="Stories publicados" value={number(data.current.stories)} hint="Stories publicados no período" tone="indigo" delta={<DeltaPill value={data.current.stories} previous={data.previous.stories} suffix={versus(days)} />}>
              <Sparkline data={values(data.series)} tone="indigo" isDark={false} />
            </KpiCard>
            <KpiCard icon={Eye} label="Visualizações" value={data.current.views === null ? "—" : compact(data.current.views)} hint="Visualizações somadas dos stories do período" tone="violet" delta={<DeltaPill value={data.current.views} previous={data.previous.views} suffix={versus(days)} />} meta={data.current.viewsPerStory === null ? "Após liberar as métricas" : <>{number(data.current.viewsPerStory)} por story</>}>
              {data.current.views !== null && <Sparkline data={values(data.viewsSeries)} tone="violet" isDark={false} />}
            </KpiCard>
            <KpiCard icon={Users} label="Alcance" value={data.current.reach === null ? "—" : compact(data.current.reach)} hint="Contas alcançadas, somando os stories do período" tone="sky" delta={<DeltaPill value={data.current.reach} previous={data.previous.reach} suffix={versus(days)} />} meta={data.current.reach === null ? "Após liberar as métricas" : undefined} />
            <KpiCard icon={MessageSquareReply} label="Respostas" value={data.current.replies === null ? "—" : compact(data.current.replies)} hint="Respostas recebidas nos stories do período" tone="emerald" delta={<DeltaPill value={data.current.replies} previous={data.previous.replies} suffix={versus(days)} />} meta={data.current.interactions === null ? "Após liberar as métricas" : <>{compact(data.current.interactions)} interações no total</>} />
          </div>
          {!insights && <InsightsNotice />}
        </>
      )}
    </Frame>
  );
}
