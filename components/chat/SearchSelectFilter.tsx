"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";

const plain = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export type SearchSelectOption = { value: string; label: string; hint?: string };

type Props = {
  /** Nome do filtro ("loja", "estado"): rótulos de acessibilidade, busca e limpar. */
  name: string;
  value: string;
  onChange: (value: string) => void;
  options: SearchSelectOption[];
  /** Texto e opção de "sem filtro" ("Todas as lojas"). */
  allLabel: string;
  icon: React.ReactNode;
};

/** Filtro da lista do /chat com busca e X para limpar (mesmo visual do filtro de atendente). */
export function SearchSelectFilter({ name, value, onChange, options, allLabel, icon }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState<{ top: number; left: number; width: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const place = () => {
      const rect = triggerRef.current!.getBoundingClientRect();
      const width = Math.min(Math.max(rect.width, 240), window.innerWidth - 16);
      setPosition({ top: rect.bottom + 4, left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)), width });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const term = plain(query.trim());
    return term ? options.filter((option) => plain(`${option.label} ${option.hint ?? ""}`).includes(term)) : options;
  }, [options, query]);

  const selected = value ? options.find((option) => option.value === value) : undefined;
  const text = selected?.label ?? (value || allLabel);

  const choose = (next: string) => {
    onChange(next);
    setOpen(false);
    setQuery("");
  };

  const option = (key: string, label: string, checked: boolean, hint?: string) => (
    <button
      key={key}
      type="button"
      role="option"
      aria-selected={checked}
      onClick={() => choose(key)}
      className={`flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-slate-100 dark:hover:bg-white/5 ${checked ? "font-semibold text-[#002187] dark:text-[#C4D600]" : "text-slate-700 dark:text-slate-200"}`}
    >
      <span className="min-w-0 flex-1 break-words">{label}</span>
      {hint && <span className="shrink-0 whitespace-nowrap text-[10px] font-semibold text-slate-400">{hint}</span>}
      {checked && <Check className="h-3.5 w-3.5 shrink-0" />}
    </button>
  );

  return (
    <div className="relative flex min-w-0">
      <button
        ref={triggerRef}
        type="button"
        title={`Filtrar por ${name}: ${text}`}
        aria-label={`Filtrar por ${name}: ${text}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={`flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-lg border bg-white px-3 text-xs font-medium text-slate-700 outline-none transition-all hover:bg-slate-50 focus:border-[#002187] dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700/50 dark:focus:border-[#C4D600] ${value ? "border-[#C4D600] pr-8" : "border-slate-200/80 dark:border-slate-700/80"}`}
      >
        <span className="shrink-0 text-slate-400">{icon}</span>
        <span className="min-w-0 flex-1 truncate whitespace-nowrap text-left">{text}</span>
        {!value && <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
      </button>
      {value && (
        <button
          type="button"
          title={`Limpar filtro de ${name}`}
          aria-label={`Limpar filtro de ${name}`}
          onClick={() => choose("")}
          className="absolute right-1 top-1/2 grid h-6 w-6 -translate-y-1/2 cursor-pointer place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-700"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
      {/* Só abre depois de um clique (já no navegador): o document.body existe. */}
      {open && position && typeof document !== "undefined" && createPortal(
        <div
          ref={panelRef}
          role="listbox"
          aria-label={allLabel}
          style={{ position: "fixed", top: position.top, left: position.left, width: position.width }}
          className="z-[70] overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-slate-700 dark:bg-[#07194f]"
        >
          {options.length > 6 && (
            <div className="relative mb-1">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={`Buscar ${name}...`}
                aria-label={`Buscar ${name}`}
                className="h-8 w-full rounded-lg border border-slate-200/80 bg-slate-50 pl-8 pr-2 text-xs outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]"
              />
            </div>
          )}
          <div className="max-h-72 overflow-y-auto">
            {!query.trim() && option("", allLabel, !value)}
            {!query.trim() && options.length > 0 && <div className="my-1 border-t border-slate-100 dark:border-slate-800" />}
            {filtered.map((item) => option(item.value, item.label, value === item.value, item.hint))}
            {filtered.length === 0 && <p className="px-2 py-3 text-center text-xs text-slate-500 dark:text-slate-400">Nada encontrado.</p>}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
