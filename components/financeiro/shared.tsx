"use client";

import { CheckCheck, Check, Clock, Ban, Copy, AlertCircle, Loader2, XCircle, PhoneOff, Hourglass, Filter } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { DISPATCH_STATUS_LABEL } from "@/lib/billing/rules";

export type FilterState = {
  dueFrom: string;
  dueTo: string;
  issuedFrom: string;
  issuedTo: string;
  stores: string[];
  stage: "any" | "none" | "call1" | "call2";
  minDaysLate: string;
  maxDaysLate: string;
  minAmount: string;
  maxAmount: string;
  search: string;
};

const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });
export const today = () => dayFormat.format(new Date());
export const shiftDay = (day: string, days: number) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export const defaultFilters = (): FilterState => ({
  dueFrom: shiftDay(today(), -180), dueTo: shiftDay(today(), 15), issuedFrom: "", issuedTo: "", stores: [], stage: "any",
  minDaysLate: "", maxDaysLate: "", minAmount: "", maxAmount: "", search: "",
});

/** Atalhos vindos da Régua (?stage=call1&minDaysLate=60&store=7) aplicados por cima dos filtros padrão. */
export function filtersFromQuery(search: string, base: FilterState = defaultFilters()): FilterState {
  const query = new URLSearchParams(search);
  const digits = (key: string) => (query.get(key) ?? "").replace(/\D/g, "");
  const stage = query.get("stage");
  return {
    ...base,
    ...(stage === "none" || stage === "call1" || stage === "call2" || stage === "any" ? { stage } : {}),
    ...(query.has("minDaysLate") ? { minDaysLate: digits("minDaysLate") } : {}),
    ...(query.has("maxDaysLate") ? { maxDaysLate: digits("maxDaysLate") } : {}),
    ...(query.get("store") ? { stores: [digits("store")].filter(Boolean) } : {}),
    ...(/^\d{4}-\d{2}-\d{2}$/.test(query.get("dueFrom") ?? "") ? { dueFrom: query.get("dueFrom")! } : {}),
    ...(/^\d{4}-\d{2}-\d{2}$/.test(query.get("dueTo") ?? "") ? { dueTo: query.get("dueTo")! } : {}),
  };
}

/** Estado da tela → corpo da API (vazio = sem filtro). */
export const filtersBody = (filters: FilterState) => ({
  ...filters,
  issuedFrom: filters.issuedFrom || null,
  issuedTo: filters.issuedTo || null,
  minDaysLate: filters.minDaysLate === "" ? null : Number(filters.minDaysLate),
  maxDaysLate: filters.maxDaysLate === "" ? null : Number(filters.maxDaysLate),
  minAmount: filters.minAmount === "" ? null : Number(filters.minAmount.replace(",", ".")),
  maxAmount: filters.maxAmount === "" ? null : Number(filters.maxAmount.replace(",", ".")),
  search: filters.search || null,
});

export const money = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const brDate = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "-");
export const brDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "-";
export const titleName = (value: string) => value.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, space: string, letter: string) => `${space}${letter.toUpperCase()}`);

export const inputClass = "h-9 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-800 outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-[#051647] dark:text-white";
export const labelClass = "block min-w-0 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400";
export const primaryButton = "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#051647] px-3 text-xs font-semibold text-white hover:bg-[#002187] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#C4D600] dark:text-[#051647]";
export const ghostButton = "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-transparent dark:text-slate-200 dark:hover:bg-white/5";
export const cardClass = "min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#07194f]";

export function PageHeader({ title, description, children }: { title: string; description: string; children?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="break-words text-xl font-bold text-slate-900 sm:text-2xl dark:text-white">{title}</h1>
        <p className="mt-1 break-words text-xs text-slate-500 dark:text-slate-400">{description}</p>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

const STATUS_STYLE: Record<string, { icon: LucideIcon; className: string }> = {
  pending: { icon: Clock, className: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300" },
  sending: { icon: Loader2, className: "bg-blue-50 text-[#002187] dark:bg-blue-500/10 dark:text-blue-300" },
  sent: { icon: Check, className: "bg-blue-50 text-[#002187] dark:bg-blue-500/10 dark:text-blue-300" },
  delivered: { icon: CheckCheck, className: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" },
  read: { icon: CheckCheck, className: "bg-[#C4D600]/25 text-[#051647] dark:bg-[#C4D600]/20 dark:text-[#C4D600]" },
  failed: { icon: XCircle, className: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300" },
  cancelled: { icon: Ban, className: "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-400" },
  ignored_invalid_phone: { icon: PhoneOff, className: "bg-[#F7915E]/15 text-[#b4521f] dark:text-[#F7915E]" },
  ignored_duplicate: { icon: Copy, className: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300" },
  ignored_not_ready: { icon: Hourglass, className: "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-400" },
};

export function StatusBadge({ status }: { status: string }) {
  const style = STATUS_STYLE[status] ?? { icon: AlertCircle, className: "bg-slate-100 text-slate-600" };
  const Icon = style.icon;
  return (
    <span className={`inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${style.className}`}>
      <Icon className="h-3 w-3 shrink-0" />
      <span className="truncate">{DISPATCH_STATUS_LABEL[status] ?? status}</span>
    </span>
  );
}

export function StageBadge({ stage }: { stage: "none" | "call1" | "call2" }) {
  const label = stage === "call2" ? "2ª chamada" : stage === "call1" ? "1ª chamada" : "Sem chamada";
  const className = stage === "call2" ? "bg-[#F7915E]/15 text-[#b4521f] dark:text-[#F7915E]" : stage === "call1" ? "bg-blue-50 text-[#002187] dark:bg-blue-500/10 dark:text-blue-300" : "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-400";
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${className}`}>{label}</span>;
}

/** Filtros comuns (Inadimplentes e Campanhas): período, loja, etapa, valor e dias em atraso. */
export function BillingFiltersForm({ value, onChange, stores, showSearch = true }: { value: FilterState; onChange: (next: FilterState) => void; stores: { code: string; name: string }[]; showSearch?: boolean }) {
  const set = <K extends keyof FilterState>(key: K, next: FilterState[K]) => onChange({ ...value, [key]: next });
  return (
    <div className="grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-4">
      <label className={labelClass}>Vencimento de<input type="date" className={`${inputClass} mt-1`} value={value.dueFrom} onChange={(event) => set("dueFrom", event.target.value)} /></label>
      <label className={labelClass}>Vencimento até<input type="date" className={`${inputClass} mt-1`} value={value.dueTo} onChange={(event) => set("dueTo", event.target.value)} /></label>
      <label className={labelClass}>Emissão de<input type="date" className={`${inputClass} mt-1`} value={value.issuedFrom} onChange={(event) => set("issuedFrom", event.target.value)} /></label>
      <label className={labelClass}>Emissão até<input type="date" className={`${inputClass} mt-1`} value={value.issuedTo} onChange={(event) => set("issuedTo", event.target.value)} /></label>
      <label className={`${labelClass} col-span-2 lg:col-span-1`}>Loja
        <select className={`${inputClass} mt-1 cursor-pointer`} value={value.stores[0] ?? ""} onChange={(event) => set("stores", event.target.value ? [event.target.value] : [])}>
          <option value="">Todas as lojas</option>
          {stores.map((store) => <option key={store.code} value={store.code}>{store.name || `LJ ${store.code}`}</option>)}
        </select>
      </label>
      <label className={`${labelClass} col-span-2 lg:col-span-1`}>Etapa da régua
        <select className={`${inputClass} mt-1 cursor-pointer`} value={value.stage} onChange={(event) => set("stage", event.target.value as FilterState["stage"])}>
          <option value="any">Todas</option>
          <option value="none">Ainda sem chamada</option>
          <option value="call1">Já recebeu a 1ª</option>
          <option value="call2">Já recebeu a 2ª</option>
        </select>
      </label>
      <label className={labelClass}>Atraso mín. (dias)<input inputMode="numeric" className={`${inputClass} mt-1`} value={value.minDaysLate} onChange={(event) => set("minDaysLate", event.target.value.replace(/\D/g, ""))} /></label>
      <label className={labelClass}>Atraso máx. (dias)<input inputMode="numeric" className={`${inputClass} mt-1`} value={value.maxDaysLate} onChange={(event) => set("maxDaysLate", event.target.value.replace(/\D/g, ""))} /></label>
      <label className={labelClass}>Valor mín. (R$)<input inputMode="decimal" className={`${inputClass} mt-1`} value={value.minAmount} onChange={(event) => set("minAmount", event.target.value.replace(/[^\d,.]/g, ""))} /></label>
      <label className={labelClass}>Valor máx. (R$)<input inputMode="decimal" className={`${inputClass} mt-1`} value={value.maxAmount} onChange={(event) => set("maxAmount", event.target.value.replace(/[^\d,.]/g, ""))} /></label>
      {showSearch && (
        <label className={`${labelClass} col-span-2`}>Cliente ou CPF<input className={`${inputClass} mt-1`} value={value.search} placeholder="Buscar" onChange={(event) => set("search", event.target.value)} /></label>
      )}
    </div>
  );
}

export function FilterToggle({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={ghostButton} aria-expanded={open}>
      <Filter className="h-3.5 w-3.5" />{open ? "Ocultar filtros" : "Filtros"}
    </button>
  );
}

export async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string }).error || "Não foi possível carregar.");
  return body as T;
}
