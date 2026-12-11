"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { animate, AnimatePresence, motion } from "motion/react";
import { Area, AreaChart, ResponsiveContainer, YAxis } from "recharts";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Check, Download, Info, Minus, X, type LucideIcon } from "lucide-react";

/* ------------------------------------------------------------------ */
/* Formatação                                                          */
/* ------------------------------------------------------------------ */

export const int = (n: number) => Math.round(n).toLocaleString("pt-BR");
export const dec = (n: number, digits = 1) => n.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const money = (n: number) => {
  const abs = Math.abs(n);
  const sign = n < 0 ? "−" : "";
  if (abs >= 1_000_000) return `${sign}R$ ${(abs / 1_000_000).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`;
  if (abs >= 10_000) return `${sign}R$ ${(abs / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
  return `${sign}${abs.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })}`;
};
export const moneyFull = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
export const pct = (n: number | null, signed = false) =>
  n === null || !Number.isFinite(n) ? "—" : `${signed && n > 0 ? "+" : ""}${n < 0 ? "−" : ""}${(Math.abs(n) * 100).toLocaleString("pt-BR", { maximumFractionDigits: Math.abs(n) < 0.1 ? 1 : 0 })}%`;
export const change = (a: number, b: number) => (b > 0 ? (a - b) / b : null);
export const dateBR = (s: string) => s.split("-").reverse().join("/");
export const shortDate = (s: string) => s.split("-").reverse().slice(0, 2).join("/");
export const round2 = (n: number) => Math.round(n * 100) / 100;

const CAT_LABEL: Record<string, string> = {
  ARMACAO: "Armações",
  "OCULOS SOLAR": "Solares",
  "LENTES DE CONTATO": "Lentes de contato",
  "LENTE PRONTA": "Lente pronta",
  ACESSORIOS: "Acessórios",
  LENTES: "Lentes (laboratório)",
  SERVICOS: "Serviços",
};
export const catLabel = (c: string) => CAT_LABEL[c] ?? c.charAt(0) + c.slice(1).toLowerCase();
export const SHELF_CATEGORIES = ["ARMACAO", "OCULOS SOLAR", "LENTES DE CONTATO", "LENTE PRONTA", "ACESSORIOS"];

/** Cores das séries (validadas para daltonismo e contraste no fundo claro). */
export const COLORS = { up: "#1f4fd1", down: "#e2733d", brand: "#051647", brand2: "#002187", lime: "#C4D600", orange: "#F7915E", muted: "#cbd5e1", good: "#0aac23", warning: "#fbb315", serious: "#f18a59", critical: "#dc3c3d" };

/* ------------------------------------------------------------------ */
/* Dados                                                               */
/* ------------------------------------------------------------------ */

/** Respostas recentes em memória: voltar para uma aba já vista abre na hora, sem esperar o servidor. */
const CLIENT_TTL_MS = 2 * 60_000;
const clientCache = new Map<string, { at: number; data: unknown }>();
const fresh = (url: string | null) => {
  const hit = url ? clientCache.get(url) : undefined;
  return hit && Date.now() - hit.at < CLIENT_TTL_MS ? hit.data : undefined;
};

/** GET com cancelamento: a troca rápida de filtros nunca mostra a resposta de um filtro antigo. */
export function useJson<T>(url: string | null) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>(() => {
    const cached = fresh(url) as T | undefined;
    return cached ? { data: cached, error: null, loading: false } : { data: null, error: null, loading: !!url };
  });
  useEffect(() => {
    if (!url) return;
    const cached = fresh(url) as T | undefined;
    if (cached) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- resposta recente em memória
      setState({ data: cached, error: null, loading: false });
      return;
    }
    const controller = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    fetch(url, { signal: controller.signal, cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? `Erro ${res.status}`);
        clientCache.set(url, { at: Date.now(), data: body });
        if (clientCache.size > 60) clientCache.delete(clientCache.keys().next().value!);
        setState({ data: body as T, error: null, loading: false });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState((s) => ({ ...s, error: error instanceof Error ? error.message : "Falha ao carregar", loading: false }));
      });
    return () => controller.abort();
  }, [url]);
  return state;
}

/** Esquece as respostas em memória (botão "Atualizar" e depois de sincronizar). */
export function clearClientCache() {
  clientCache.clear();
}

export function downloadCsv(name: string, header: string[], rows: (string | number)[][]) {
  const esc = (v: string | number) => (typeof v === "number" ? String(v).replace(".", ",") : `"${v.replace(/"/g, '""')}"`);
  const text = "﻿" + [header.map(esc), ...rows.map((r) => r.map(esc))].map((r) => r.join(";")).join("\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/* ------------------------------------------------------------------ */
/* Movimento                                                           */
/* ------------------------------------------------------------------ */

export const EASE = [0.16, 1, 0.3, 1] as const;

/** Número que conta até o valor (só anima quando o valor muda; respeita "reduzir movimento"). */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef(0);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      node.textContent = format(value);
      last.current = value;
      return;
    }
    const controls = animate(last.current, value, {
      duration: 1.1,
      ease: EASE,
      onUpdate: (v) => {
        node.textContent = format(v);
      },
    });
    last.current = value;
    return () => controls.stop();
  }, [value, format]);
  return <span ref={ref}>{format(0)}</span>;
}

/** Entrada em cascata dos blocos de uma aba. */
export function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: Math.min(delay, 0.3), ease: EASE }} className={className}>
      {children}
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* Blocos                                                              */
/* ------------------------------------------------------------------ */

export const card = "relative rounded-[22px] border border-slate-200/70 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-16px_rgba(5,22,71,0.12)]";

type Tone = "blue" | "lime" | "orange" | "rose" | "slate" | "emerald" | "amber";
const TONE: Record<Tone, string> = {
  blue: "bg-[#002187]/[0.07] text-[#002187] ring-[#002187]/10",
  lime: "bg-[#C4D600]/20 text-[#5b6400] ring-[#C4D600]/30",
  orange: "bg-[#F7915E]/15 text-[#c2561f] ring-[#F7915E]/25",
  rose: "bg-rose-500/10 text-rose-600 ring-rose-500/15",
  slate: "bg-slate-500/[0.08] text-slate-600 ring-slate-500/10",
  emerald: "bg-emerald-500/10 text-emerald-700 ring-emerald-500/15",
  amber: "bg-amber-500/10 text-amber-700 ring-amber-500/20",
};

export function IconChip({ icon: Icon, tone = "blue", size = "md" }: { icon: LucideIcon; tone?: Tone; size?: "sm" | "md" | "lg" }) {
  const box = size === "sm" ? "h-8 w-8 rounded-[10px]" : size === "lg" ? "h-12 w-12 rounded-2xl" : "h-10 w-10 rounded-xl";
  const glyph = size === "sm" ? "h-4 w-4" : size === "lg" ? "h-6 w-6" : "h-[18px] w-[18px]";
  return (
    <span className={`grid shrink-0 place-items-center ring-1 ring-inset ${box} ${TONE[tone]}`}>
      <Icon className={glyph} strokeWidth={2} />
    </span>
  );
}

export function Panel({
  icon,
  tone = "blue",
  title,
  subtitle,
  actions,
  children,
  className = "",
  bodyClass = "",
  delay = 0,
}: {
  icon?: LucideIcon;
  tone?: Tone;
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClass?: string;
  delay?: number;
}) {
  return (
    <motion.section initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.55, delay, ease: EASE }} className={`${card} min-w-0 ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-3 px-4 pb-3 pt-4 sm:px-6 sm:pt-5">
          <div className="flex min-w-0 items-start gap-3">
            {icon && <IconChip icon={icon} tone={tone} size="sm" />}
            <div className="min-w-0">
              {title && <h2 className="text-[15px] font-semibold tracking-tight text-slate-900">{title}</h2>}
              {subtitle && <p className="mt-0.5 max-w-3xl text-xs leading-relaxed text-slate-500">{subtitle}</p>}
            </div>
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={bodyClass}>{children}</div>
    </motion.section>
  );
}

/** Cartão de indicador: valor animado, variação contra a comparação e mini gráfico opcional. */
export function Kpi({
  icon,
  tone = "blue",
  label,
  value,
  format,
  previous,
  lowerIsBetter = false,
  sub,
  spark,
  delay = 0,
  text,
}: {
  icon: LucideIcon;
  tone?: Tone;
  label: string;
  value: number;
  format: (n: number) => string;
  previous?: number | null;
  lowerIsBetter?: boolean;
  sub?: ReactNode;
  spark?: number[];
  delay?: number;
  /** Valor em texto (sem animação), para o que não é número. */
  text?: string;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 18, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.6, delay, ease: EASE }}
      whileHover={{ y: -3 }}
      className={`${card} group @container flex min-w-0 flex-col overflow-hidden p-4 sm:p-5`}
    >
      <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-gradient-to-br from-[#C4D600]/0 to-[#C4D600]/0 blur-2xl transition-all duration-500 group-hover:from-[#C4D600]/25 group-hover:to-[#002187]/10" />
      <div className="relative flex items-start justify-between gap-2">
        <p className="text-[12.5px] font-medium leading-snug text-slate-500">{label}</p>
        <IconChip icon={icon} tone={tone} size="sm" />
      </div>
      <p className="relative mt-2 whitespace-nowrap text-[length:clamp(1.15rem,11cqw,1.85rem)] font-semibold leading-tight tracking-tight text-slate-900 tabular-nums">
        {text ?? <CountUp value={value} format={format} />}
      </p>
      <div className="relative mt-1.5 flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
        {previous !== undefined && <DeltaPill value={value} previous={previous} lowerIsBetter={lowerIsBetter} />}
        {sub}
      </div>
      {spark && spark.length > 1 && (
        <div className="relative -mx-1 mt-auto pt-3">
          <Spark data={spark} />
        </div>
      )}
    </motion.section>
  );
}

function Spark({ data }: { data: number[] }) {
  const id = useId().replace(/:/g, "");
  const points = data.map((v, i) => ({ i, v }));
  return (
    <div className="h-10 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={COLORS.brand2} stopOpacity={0.22} />
              <stop offset="100%" stopColor={COLORS.brand2} stopOpacity={0} />
            </linearGradient>
          </defs>
          <YAxis hide domain={["dataMin", "dataMax"]} />
          <Area type="monotone" dataKey="v" stroke={COLORS.brand2} strokeWidth={2} fill={`url(#${id})`} isAnimationActive animationDuration={1200} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Variação em pílula: ícone + sinal (nunca só cor). */
export function DeltaPill({ value, previous, lowerIsBetter = false, label }: { value: number; previous: number | null; lowerIsBetter?: boolean; label?: string }) {
  if (previous === null || previous === 0) return <span className="text-[11px] text-slate-400">sem comparação</span>;
  const ratio = (value - previous) / Math.abs(previous);
  if (Math.abs(ratio) < 0.005)
    return (
      <span className="inline-flex items-center gap-0.5 rounded-full bg-slate-500/10 px-2 py-0.5 text-[11px] font-semibold text-slate-500 ring-1 ring-inset ring-slate-500/15">
        <Minus className="h-3 w-3" />
        estável
      </span>
    );
  const good = lowerIsBetter ? ratio < 0 : ratio > 0;
  const Icon = ratio > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ring-1 ring-inset ${good ? "bg-[#1f4fd1]/10 text-[#1f4fd1] ring-[#1f4fd1]/20" : "bg-[#e2733d]/10 text-[#b8501c] ring-[#e2733d]/25"}`}>
      <Icon className="h-3 w-3" />
      {pct(ratio, true)}
      {label && <span className="ml-1 font-normal text-slate-500">{label}</span>}
    </span>
  );
}

/** Variação em texto: ícone + valor (crescimento azul, queda laranja). */
export function Delta({ value, money: asMoney = false, ratio, className = "" }: { value: number; money?: boolean; ratio?: number | null; className?: string }) {
  const Icon = value > 0 ? ArrowUpRight : value < 0 ? ArrowDownRight : Minus;
  const color = value > 0 ? "text-intel-up" : value < 0 ? "text-[#c85a22]" : "text-slate-400";
  return (
    <span className={`inline-flex items-center gap-0.5 whitespace-nowrap font-semibold tabular-nums ${color} ${className}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      {asMoney ? money(Math.abs(value)) : int(Math.abs(value))}
      {ratio !== undefined && <span className="ml-0.5 font-medium opacity-80">({pct(ratio, true)})</span>}
    </span>
  );
}

/** Controle segmentado com a pílula deslizando entre as opções. */
export function Seg<T extends string | number>({ value, options, onChange, size = "md", dark = false }: { value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; size?: "sm" | "md"; dark?: boolean }) {
  const id = useId();
  return (
    <div className={`no-scrollbar inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl p-1 ${dark ? "bg-white/10 ring-1 ring-inset ring-white/15" : "border border-slate-200/80 bg-slate-50"}`}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            title={o.title}
            onClick={() => onChange(o.value)}
            aria-pressed={on}
            className={`relative shrink-0 cursor-pointer whitespace-nowrap rounded-lg font-semibold transition-colors ${size === "sm" ? "px-2.5 py-1 text-[11.5px]" : "px-3 py-1.5 text-xs"} ${
              on ? (dark ? "text-[#051647]" : "text-white") : dark ? "text-white/70 hover:text-white" : "text-slate-500 hover:text-slate-900"
            }`}
          >
            {on && <motion.span layoutId={id} className={`absolute inset-0 rounded-lg shadow-sm ${dark ? "bg-[#C4D600]" : "bg-[#051647]"}`} transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
            <span className="relative flex items-center gap-1.5">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Chips({ options, selected, onToggle, label = catLabel }: { options: string[]; selected: string[]; onToggle: (c: string) => void; label?: (c: string) => string }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((c) => {
        const on = selected.includes(c);
        return (
          <motion.button
            key={c}
            type="button"
            layout
            whileTap={{ scale: 0.95 }}
            onClick={() => onToggle(c)}
            aria-pressed={on}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${on ? "border-[#051647] bg-[#051647] text-white shadow-sm" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"}`}
          >
            {on && <Check className="h-3 w-3 text-[#C4D600]" strokeWidth={3} />}
            {label(c)}
          </motion.button>
        );
      })}
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">{label}</span>
      {children}
    </label>
  );
}

export const inputClass = "h-10 cursor-pointer rounded-xl border border-slate-200/80 bg-white px-3 text-[13px] font-medium text-slate-800 shadow-sm outline-none transition focus:border-[#002187]/40 focus:ring-2 focus:ring-[#002187]/15";

export function GhostButton({ icon: Icon = Download, children, onClick, disabled }: { icon?: LucideIcon; children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:text-slate-900 disabled:cursor-wait disabled:opacity-50"
    >
      <Icon className="h-3.5 w-3.5" />
      {children}
    </button>
  );
}

export function StoreTag({ label, sub, region }: { label: string; sub?: string; region?: string }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 font-semibold text-slate-900">
        <span className="truncate">{label}</span>
        {region && <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">{region}</span>}
      </div>
      {sub && <div className="truncate text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

/** Paginação simples (páginas começam em 1). */
export function Pager({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (total <= size) return <p className="px-4 py-3 text-xs text-slate-500 sm:px-6">{int(total)} {total === 1 ? "item" : "itens"}</p>;
  const btn = "inline-flex h-8 cursor-pointer items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-xs text-slate-500 sm:px-6">
      <span>
        <b className="font-semibold text-slate-700 tabular-nums">
          {int((page - 1) * size + 1)}–{int(Math.min(page * size, total))}
        </b>{" "}
        de <b className="font-semibold text-slate-700 tabular-nums">{int(total)}</b>
      </span>
      <div className="flex items-center gap-1.5">
        <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className={btn}>
          Anterior
        </button>
        <span className="px-2 tabular-nums">
          {page} / {pages}
        </span>
        <button type="button" disabled={page >= pages} onClick={() => onPage(page + 1)} className={btn}>
          Próxima
        </button>
      </div>
    </div>
  );
}

export const Skel = ({ className = "" }: { className?: string }) => <div className={`animate-pulse rounded-2xl bg-gradient-to-r from-slate-200/70 via-slate-100 to-slate-200/70 ${className}`} />;

export function Loading({ text = "Carregando…" }: { text?: string }) {
  return (
    <div className="space-y-4" aria-busy>
      <p className="flex items-center gap-2 text-sm text-slate-500">
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#C4D600] opacity-75" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-[#9aa800]" />
        </span>
        {text}
      </p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skel key={i} className="h-32" />
        ))}
      </div>
      <Skel className="h-80" />
    </div>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
      {message}
    </div>
  );
}

export function Notice({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warn" }) {
  const Icon = tone === "warn" ? AlertTriangle : Info;
  return (
    <div className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs leading-relaxed text-slate-700 ${tone === "warn" ? "border-amber-200 bg-amber-50" : "border-slate-200 bg-slate-50"}`}>
      <Icon className={`mt-px h-4 w-4 shrink-0 ${tone === "warn" ? "text-amber-500" : "text-slate-400"}`} />
      <div>{children}</div>
    </div>
  );
}

export function Empty({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text?: string }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-slate-50 text-slate-400 ring-1 ring-slate-200">
        <Icon className="h-5 w-5" />
      </span>
      <p className="mt-3 text-sm font-semibold text-slate-700">{title}</p>
      {text && <p className="mt-1 max-w-sm text-xs text-slate-500">{text}</p>}
    </div>
  );
}

/** Barra horizontal animada (participação, cobertura). */
export function Bar({ value, max, color = COLORS.brand2, className = "h-2", delay = 0 }: { value: number; max: number; color?: string; className?: string; delay?: number }) {
  const width = max > 0 ? Math.max(1.5, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className={`w-full overflow-hidden rounded-full bg-slate-100 ${className}`}>
      <motion.div initial={{ width: 0 }} animate={{ width: `${width}%` }} transition={{ duration: 0.9, delay, ease: EASE }} className="h-full rounded-full" style={{ background: color }} />
    </div>
  );
}

/** Barra a partir do centro: queda para a esquerda (laranja), crescimento para a direita (azul). */
export function Diverging({ value, max, className = "h-2.5" }: { value: number; max: number; className?: string }) {
  const width = `${Math.max(1.5, (Math.abs(value) / Math.max(max, 1)) * 50)}%`;
  const negative = value < 0;
  return (
    <div className={`relative w-full ${className}`}>
      <div className="absolute inset-y-[-4px] left-1/2 w-px bg-slate-300" />
      <motion.div
        initial={{ width: 0 }}
        animate={{ width }}
        transition={{ duration: 0.8, ease: EASE }}
        className={`absolute inset-y-0 ${negative ? "rounded-l-[4px]" : "rounded-r-[4px]"}`}
        style={{ ...(negative ? { right: "50%" } : { left: "50%" }), background: negative ? COLORS.down : COLORS.up }}
      />
    </div>
  );
}

/** Gaveta lateral montada no body (fora de qualquer transform). */
export function Drawer({ open, onClose, title, subtitle, badge, children }: { open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; badge?: ReactNode; children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- portal só depois da hidratação
    setMounted(true);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[100] flex justify-end">
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-[#051647]/45 backdrop-blur-sm" onClick={onClose} />
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 36 }}
            className="relative flex h-full w-full max-w-2xl flex-col overflow-hidden bg-white shadow-2xl sm:rounded-l-[28px]"
          >
            <div className="relative overflow-hidden bg-gradient-to-br from-[#051647] to-[#002187] px-5 py-5 text-white sm:px-6">
              <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-[#C4D600]/20 blur-3xl" />
              <div className="relative flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-semibold">{title}</h2>
                    {badge}
                  </div>
                  {subtitle && <p className="mt-0.5 text-xs text-white/65">{subtitle}</p>}
                </div>
                <button type="button" onClick={onClose} aria-label="Fechar" className="cursor-pointer rounded-xl p-2 text-white/70 transition hover:bg-white/10 hover:text-white">
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export const th = "px-3 py-2.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-400";
