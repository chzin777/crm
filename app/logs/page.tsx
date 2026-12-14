"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, RotateCw, ScrollText, Search } from "lucide-react";
import { FormSelect } from "@/components/FormSelect";

type LogRow = { id: string; at: string; userName: string; userEmail: string; method: string; path: string; area: string; action: string; details: Record<string, unknown> | null; ip: string | null };
type LogResponse = { rows: LogRow[]; total: number; page: number; pageSize: number; users: { id: string; name: string }[]; areas: string[]; error?: string };

const ALL_USERS = "Todas as pessoas";
const ALL_AREAS = "Todas as áreas";
const TZ = "America/Sao_Paulo";
const dateOf = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: TZ });
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit" });

const DETAIL_LABELS: Record<string, string> = { automacao: "Automação", statusAntes: "Status antes", statusDepois: "Status depois", nomeAntes: "Nome antes" };
const STATUS_LABELS: Record<string, string> = { active: "Ativa", paused: "Pausada", draft: "Rascunho" };
const detailText = (details: Record<string, unknown> | null) =>
  Object.entries(details ?? {})
    .filter(([key]) => key !== "id")
    .map(([key, value]) => `${DETAIL_LABELS[key] ?? key}: ${typeof value === "string" ? (STATUS_LABELS[value] ?? value) : JSON.stringify(value)}`)
    .join(" · ");

/** Logs do sistema: quem fez o quê, em que data e hora (ações que alteram dados no CRM). */
export default function LogsPage() {
  const [data, setData] = useState<LogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [user, setUser] = useState(ALL_USERS);
  const [area, setArea] = useState(ALL_AREAS);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => { setQuery(search.trim()); setPage(0); }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const userId = useMemo(() => data?.users.find((item) => item.name === user)?.id ?? "", [data, user]);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ page: String(page) });
    if (query) params.set("q", query);
    if (userId) params.set("userId", userId);
    if (area !== ALL_AREAS) params.set("area", area);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    try {
      const response = await fetch(`/api/audit-logs?${params}`, { cache: "no-store", signal });
      const body = (await response.json().catch(() => null)) as LogResponse | null;
      if (!response.ok || !body) throw new Error(body?.error ?? "Não foi possível carregar os logs.");
      setData(body);
    } catch (cause) {
      if ((cause as { name?: string })?.name === "AbortError") return;
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar os logs.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [page, query, userId, area, from, to]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca ao mudar filtro/página (loading + resposta)
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const resetPage = <T,>(setter: (value: T) => void) => (value: T) => { setter(value); setPage(0); };

  return (
    <div className="min-w-0 space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[#051647] dark:text-white"><ScrollText className="h-6 w-6 shrink-0" />Logs do sistema</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Quem fez o quê no CRM, com data e hora. Registra toda ação que altera dados (criar, alterar, excluir, ativar, pausar, enviar).</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
          <RotateCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />Atualizar
        </button>
      </header>

      <div className="flex flex-wrap items-end gap-2">
        <label className="relative min-w-0 flex-1 basis-60">
          <span className="sr-only">Buscar</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por ação, pessoa ou e-mail..." className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:focus:border-[#C4D600]" />
        </label>
        <div className="w-full sm:w-52"><FormSelect label="Pessoa" value={user} options={[ALL_USERS, ...(data?.users.map((item) => item.name) ?? [])]} onChange={resetPage(setUser)} /></div>
        <div className="w-full sm:w-52"><FormSelect label="Área" value={area} options={[ALL_AREAS, ...(data?.areas ?? [])]} onChange={resetPage(setArea)} /></div>
        <label className="text-xs text-slate-500 dark:text-slate-400">De<input type="date" value={from} onChange={(event) => resetPage(setFrom)(event.target.value)} className="mt-1 block h-10 rounded-xl border border-slate-200 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" /></label>
        <label className="text-xs text-slate-500 dark:text-slate-400">Até<input type="date" value={to} onChange={(event) => resetPage(setTo)(event.target.value)} className="mt-1 block h-10 rounded-xl border border-slate-200 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" /></label>
      </div>

      <section className="relative min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#07194f]">
        {loading && data && (
          <div role="status" className="absolute inset-x-0 top-0 z-10 flex items-center justify-center gap-2 bg-white/80 py-2 text-xs font-medium text-slate-600 dark:bg-[#07194f]/80 dark:text-slate-300"><Loader2 className="h-3.5 w-3.5 animate-spin" />Carregando...</div>
        )}
        {error ? (
          <p role="alert" className="p-6 text-center text-sm font-medium text-[#9a3d12] dark:text-[#F7915E]">{error}</p>
        ) : !data ? (
          <p role="status" className="flex items-center justify-center gap-2 p-10 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Carregando logs...</p>
        ) : data.rows.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">Nenhuma ação registrada com esses filtros. O registro começou em 14/12/2026.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:bg-white/[0.04] dark:text-slate-400">
                <tr><th className="px-4 py-2.5">Data</th><th className="px-4 py-2.5">Hora</th><th className="px-4 py-2.5">Quem fez</th><th className="px-4 py-2.5">O que fez</th><th className="px-4 py-2.5">Área</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.rows.map((row) => (
                  <tr key={row.id} className="align-top">
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-700 dark:text-slate-200">{dateOf(row.at)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-slate-700 dark:text-slate-200">{timeOf(row.at)}</td>
                    <td className="min-w-0 px-4 py-2.5"><p className="break-words font-medium text-slate-900 dark:text-white">{row.userName || "Sem nome"}</p><p className="break-words text-[11px] text-slate-500">{row.userEmail}</p></td>
                    <td className="min-w-0 px-4 py-2.5">
                      <p className="break-words font-medium text-slate-900 dark:text-white">{row.action}</p>
                      {detailText(row.details) && <p className="break-words text-[11px] text-slate-500">{detailText(row.details)}</p>}
                      <p className="break-all text-[10px] text-slate-400" title={row.ip ? `IP ${row.ip}` : undefined}>{row.method} {row.path}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-600 dark:text-slate-300">{row.area}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500 dark:border-slate-800">
            <span>{data.total.toLocaleString("pt-BR")} registro(s) · página {page + 1} de {totalPages}</span>
            <div className="flex gap-1">
              <button type="button" disabled={page === 0 || loading} onClick={() => setPage((value) => value - 1)} aria-label="Página anterior" className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg border border-slate-200 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700"><ChevronLeft className="h-4 w-4" /></button>
              <button type="button" disabled={page + 1 >= totalPages || loading} onClick={() => setPage((value) => value + 1)} aria-label="Próxima página" className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg border border-slate-200 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700"><ChevronRight className="h-4 w-4" /></button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
