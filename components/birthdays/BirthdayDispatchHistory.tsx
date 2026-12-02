"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCheck, Eye, History, MessageCircleReply, Receipt, RefreshCw, Send, XCircle } from "lucide-react";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { Pagination } from "@/components/dashboard/DashboardKit";
import { BirthdayDispatchDialog } from "@/components/birthdays/BirthdayDispatchDialog";
import type { BirthdayDispatch } from "@/lib/birthdays-db";

const PAGE_SIZES = [10, 20, 50];
const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const int = (value: number) => value.toLocaleString("pt-BR");
const when = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
const CATEGORY_LABEL: Record<string, string> = { MARKETING: "Marketing", UTILITY: "Utilidade", AUTHENTICATION: "Autenticação" };

type Status = "Enviando" | "Pausado" | "Cancelado" | "Falha" | "Concluído";
const STATUS_STYLE: Record<Status, string> = {
  Enviando: "bg-[#002187]/10 text-[#002187] dark:bg-[#002187]/30 dark:text-[#C4D600]",
  Pausado: "bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300",
  Cancelado: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
  Falha: "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300",
  Concluído: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300",
};
/** Mesma leitura de status dos envios em massa em /campanhas. */
const statusOf = (item: BirthdayDispatch): Status => {
  if (item.status === "running") return "Enviando";
  if (item.status === "paused") return "Pausado";
  if (item.status === "cancelled") return "Cancelado";
  if (item.sent === 0 && item.failed > 0) return "Falha";
  return "Concluído";
};

/** Aba Disparos de /aniversariantes: histórico dos envios de parabéns com funil, custo e detalhes de cada lote. */
export function BirthdayDispatchHistory({ refreshKey }: { refreshKey: number }) {
  const [data, setData] = useState<BirthdayDispatch[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const [details, setDetails] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);

  const load = useCallback(async (silent = false) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    if (!silent) setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/aniversariantes/disparos", { cache: "no-store", signal: controller.signal });
      const body = (await response.json().catch(() => ({}))) as { data?: BirthdayDispatch[]; error?: string };
      if (!response.ok || !body.data) throw new Error(body.error ?? "Não foi possível carregar o histórico.");
      setData(body.data);
    } catch (cause) {
      if ((cause as { name?: string })?.name === "AbortError") return;
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar o histórico.");
    } finally {
      if (request.current === controller) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load, refreshKey]);

  // Algum lote ainda enviando: atualiza sozinho a cada 5 s.
  const running = data?.some((item) => item.status === "running") ?? false;
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => void load(true), 5_000);
    return () => window.clearInterval(timer);
  }, [running, load]);

  const rows = data ?? [];
  const visible = rows.slice(page * pageSize, (page + 1) * pageSize);
  const totals = rows.reduce((sum, item) => ({ sent: sum.sent + item.sent, delivered: sum.delivered + item.delivered, replied: sum.replied + item.replied, failed: sum.failed + item.failed, estimated: sum.estimated + item.cost.estimated, real: sum.real + item.cost.real }), { sent: 0, delivered: 0, replied: 0, failed: 0, estimated: 0, real: 0 });
  const summary = [
    { label: "Disparos", value: int(rows.length), icon: History },
    { label: "Enviados", value: int(totals.sent), icon: Send },
    { label: "Entregues", value: int(totals.delivered), icon: CheckCheck },
    { label: "Respostas", value: int(totals.replied), icon: MessageCircleReply },
    { label: "Falhas", value: int(totals.failed), icon: XCircle },
    { label: "Custo real", value: brl(totals.real), hint: `estimado ${brl(totals.estimated)}`, icon: Receipt },
  ];

  return (
    <div className="space-y-4">
      <section aria-label="Resumo dos disparos" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {summary.map(({ label, value, hint, icon: Icon }) => (
          <article key={label} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-white/[0.03]">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400"><Icon className="h-3.5 w-3.5 shrink-0 text-[#F7915E]" />{label}</p>
            <p className="mt-1 break-words text-xl font-extrabold tabular-nums text-[#051647] dark:text-white">{data ? value : "—"}</p>
            {hint && data && <p className="text-[10px] text-slate-400">{hint}</p>}
          </article>
        ))}
      </section>

      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">{error}</p>}

      <section className="relative min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-white/[0.03]" aria-busy={loading}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-white/5">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#051647] dark:text-white">Histórico de disparos de aniversário</h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Custo estimado = destinatários × tarifa da categoria; real = entregues × tarifa (mesma regra de /campanhas).</p>
          </div>
          <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-[#051647] hover:bg-slate-50 disabled:opacity-60 dark:border-white/10 dark:text-white dark:hover:bg-white/5"><RefreshCw className="h-3.5 w-3.5" />Atualizar</button>
        </div>

        {loading && !data ? (
          <div className="flex justify-center py-14"><LoadingSpinner label="Carregando disparos..." /></div>
        ) : rows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <History className="mx-auto h-6 w-6 text-slate-400" />
            <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">Nenhum disparo de aniversário ainda</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Selecione aniversariantes na aba Aniversariantes e envie os parabéns.</p>
          </div>
        ) : (
          <>
            <ul className="divide-y divide-slate-100 md:hidden dark:divide-white/5" aria-label="Disparos">
              {visible.map((item) => {
                const status = statusOf(item);
                return (
                  <li key={item.id} role="button" tabIndex={0} aria-label={`Ver detalhes do disparo de ${when(item.createdAt)}`} onClick={() => setDetails(item.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setDetails(item.id); } }} className="min-w-0 cursor-pointer space-y-2 px-4 py-3 transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none dark:hover:bg-white/[0.03] dark:focus-visible:bg-white/[0.03]">
                    <div className="flex min-w-0 items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold text-slate-900 dark:text-white">{item.name}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{when(item.createdAt)}{item.userName ? ` · ${item.userName}` : ""}</p>
                      </div>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS_STYLE[status]}`}>{status}</span>
                    </div>
                    <p className="break-words text-[11px] text-slate-600 dark:text-slate-300">{item.templateName ?? "—"}{item.templateCategory ? ` · ${CATEGORY_LABEL[item.templateCategory.toUpperCase()] ?? item.templateCategory}` : ""}</p>
                    <dl className="grid grid-cols-5 gap-1 text-center">
                      {[["Enviados", item.sent], ["Entregues", item.delivered], ["Lidos", item.read], ["Respostas", item.replied], ["Falhas", item.failed]].map(([label, value]) => (
                        <div key={label} className="rounded-lg bg-slate-50 py-1.5 dark:bg-white/5"><dt className="text-[9px] text-slate-500 dark:text-slate-400">{label}</dt><dd className="text-xs font-bold tabular-nums text-slate-900 dark:text-white">{int(Number(value))}</dd></div>
                      ))}
                    </dl>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">Custo <b>{brl(item.cost.real)}</b> <span className="text-slate-400">(estimado {brl(item.cost.estimated)})</span></p>
                      <span aria-hidden="true" className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[11px] font-semibold text-[#002187] dark:border-white/10 dark:text-[#C4D600]"><Eye className="h-3.5 w-3.5" />Detalhes</span>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[960px] border-collapse text-left">
                <thead className="bg-slate-50/80 text-[10px] font-bold uppercase text-slate-400 dark:bg-white/[0.03]">
                  <tr>
                    <th className="px-4 py-3">Data e hora</th>
                    <th className="px-3 py-3">Envio</th>
                    <th className="px-3 py-3">Modelo</th>
                    <th className="px-3 py-3 text-right">Enviados</th>
                    <th className="px-3 py-3 text-right">Entregues</th>
                    <th className="px-3 py-3 text-right">Lidos</th>
                    <th className="px-3 py-3 text-right">Respostas</th>
                    <th className="px-3 py-3 text-right">Falhas</th>
                    <th className="px-3 py-3 text-right">Custo estimado / real</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {visible.map((item) => {
                    const status = statusOf(item);
                    return (
                      <tr key={item.id} onClick={() => setDetails(item.id)} title="Ver pessoas, respostas e custos do disparo" className="cursor-pointer text-xs transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                        <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-slate-600 dark:text-slate-300">{when(item.createdAt)}</td>
                        <td className="px-3 py-2.5"><p className="max-w-[240px] truncate font-semibold text-slate-900 dark:text-white" title={item.name}>{item.name}</p><p className="text-[11px] text-slate-500 dark:text-slate-400">{item.userName || "—"} · {int(item.total)} destinatário{item.total === 1 ? "" : "s"}</p></td>
                        <td className="px-3 py-2.5"><p className="max-w-[200px] truncate text-slate-700 dark:text-slate-200" title={item.templateName ?? ""}>{item.templateName ?? "—"}</p><p className="text-[11px] text-slate-500 dark:text-slate-400">{item.templateCategory ? CATEGORY_LABEL[item.templateCategory.toUpperCase()] ?? item.templateCategory : "—"}</p></td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900 dark:text-white">{int(item.sent)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-200">{int(item.delivered)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-200">{int(item.read)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-200">{int(item.replied)}</td>
                        <td className={`px-3 py-2.5 text-right tabular-nums ${item.failed ? "text-red-600 dark:text-red-400" : "text-slate-400"}`}>{int(item.failed)}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums"><span className="text-slate-500 dark:text-slate-400">{brl(item.cost.estimated)}</span> / <b className="text-[#051647] dark:text-white">{brl(item.cost.real)}</b></td>
                        <td className="px-3 py-2.5"><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS_STYLE[status]}`}>{status}{status === "Enviando" ? ` · ${int(item.pending)} na fila` : ""}</span></td>
                        <td className="px-4 py-2.5 text-right"><button type="button" onClick={(event) => { event.stopPropagation(); setDetails(item.id); }} className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[11px] font-semibold text-[#002187] hover:bg-slate-50 dark:border-white/10 dark:text-[#C4D600] dark:hover:bg-white/5"><Eye className="h-3.5 w-3.5" />Detalhes</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination className="border-t border-slate-100 px-4 py-3 dark:border-white/5" page={page} pageSize={pageSize} total={rows.length} noun="disparos" onChange={setPage} pageSizes={PAGE_SIZES} onPageSizeChange={(size) => { setPageSize(size); setPage(0); }} edges />
          </>
        )}
        {loading && data && (
          <div className="absolute inset-0 z-10 grid place-items-center bg-white/70 backdrop-blur-[1px] dark:bg-[#030d29]/70"><LoadingSpinner label="Atualizando disparos..." /></div>
        )}
      </section>

      {details && <BirthdayDispatchDialog dispatchId={details} onClose={() => setDetails(null)} />}
    </div>
  );
}
