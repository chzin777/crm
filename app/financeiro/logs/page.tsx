"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, RefreshCw, Search } from "lucide-react";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useToast } from "@/components/ToastProvider";
import { usePhoneDisplay } from "@/hooks/usePhoneDisplay";
import { DISPATCH_STATUS_LABEL } from "@/lib/billing/rules";
import { PageHeader, StatusBadge, brDateTime, cardClass, ghostButton, inputClass, labelClass, money, readJson, titleName } from "@/components/financeiro/shared";

type LogItem = {
  id: string; campaign: string; campaignId: string; callNumber: number; customerName: string; cpf: string; phone: string | null; store: string | null; amount: number;
  titleRefs: string | null; status: string; reason: string | null; createdAt: string; sentAt: string | null; deliveredAt: string | null; readAt: string | null; failedAt: string | null;
};
type LogResult = { total: number; page: number; pageSize: number; counts: Record<string, number>; items: LogItem[]; campaigns: { id: string; name: string }[] };

/** Status pedidos na auditoria (os demais aparecem em "Todos"). */
const FILTERS = ["pending", "sent", "delivered", "read", "failed", "ignored_invalid_phone", "ignored_duplicate"];

const maskCpf = (cpf: string) => (cpf.length === 11 ? `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**` : cpf);

export default function LogsCobrancaPage() {
  const toast = useToast();
  const phoneDisplay = usePhoneDisplay();
  const [status, setStatus] = useState("");
  const [campaign, setCampaign] = useState("");
  const [call, setCall] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<LogResult | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page) });
      if (status) params.set("status", status);
      if (campaign) params.set("campaign", campaign);
      if (call) params.set("call", call);
      if (query) params.set("q", query);
      setData(await readJson<LogResult>(await fetch(`/api/financeiro/logs?${params}`, { cache: "no-store" })));
    } catch (error) {
      toast.error("Logs de cobrança", error instanceof Error ? error.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [page, status, campaign, call, query, toast]);

  useEffect(() => { void load(); }, [load]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const totalAll = data ? Object.values(data.counts).reduce((total, value) => total + value, 0) : 0;

  return (
    <main className="min-w-0 space-y-5 px-0 pb-6 pt-1 sm:p-8 laptop:space-y-4 laptop:px-0 laptop:pt-1">
      <PageHeader title="Logs de Cobrança" description="Auditoria de cada envio: pendente, enviado, entregue, lido, falha e bloqueios por número inválido ou duplicidade.">
        <button type="button" className={ghostButton} disabled={loading} onClick={() => void load()}><RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />Atualizar</button>
      </PageHeader>

      <div className="-mx-1 flex min-w-0 gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
        {["", ...FILTERS].map((key) => (
          <button key={key || "all"} type="button" onClick={() => { setStatus(key); setPage(1); }}
            className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${status === key ? "border-[#051647] bg-[#051647] text-white dark:border-[#C4D600] dark:bg-[#C4D600] dark:text-[#051647]" : "border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-transparent dark:text-slate-300"}`}>
            {key ? DISPATCH_STATUS_LABEL[key] : "Todos"}
            <span className="opacity-70">{key ? data?.counts[key] ?? 0 : totalAll}</span>
          </button>
        ))}
      </div>

      <form className={`${cardClass} grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-4`} onSubmit={(event) => { event.preventDefault(); setQuery(search.trim()); setPage(1); }}>
        <label className={`${labelClass} col-span-2 lg:col-span-1`}>Campanha
          <select className={`${inputClass} mt-1 cursor-pointer`} value={campaign} onChange={(event) => { setCampaign(event.target.value); setPage(1); }}>
            <option value="">Todas</option>
            {data?.campaigns.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className={labelClass}>Chamada
          <select className={`${inputClass} mt-1 cursor-pointer`} value={call} onChange={(event) => { setCall(event.target.value); setPage(1); }}>
            <option value="">1ª e 2ª</option>
            <option value="1">1ª chamada</option>
            <option value="2">2ª chamada</option>
          </select>
        </label>
        <label className={`${labelClass} col-span-2 sm:col-span-1 lg:col-span-2`}>Cliente, CPF ou telefone
          <div className="mt-1 flex min-w-0 gap-2">
            <input className={inputClass} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar" />
            <button type="submit" className={`${ghostButton} shrink-0`} aria-label="Buscar"><Search className="h-3.5 w-3.5" /></button>
          </div>
        </label>
      </form>

      {!data ? (
        <div className="flex justify-center py-16"><LoadingSpinner label="Carregando envios" /></div>
      ) : !data.items.length ? (
        <div className={`${cardClass} py-10 text-center text-sm text-slate-500`}>Nenhum envio encontrado.</div>
      ) : (
        <>
          {/* Celular: cartões */}
          <ul className="min-w-0 space-y-2 md:hidden">
            {data.items.map((item) => (
              <li key={item.id} className={`${cardClass} space-y-1.5 p-3`}>
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <p className="min-w-0 break-words text-sm font-semibold text-slate-900 dark:text-white">{titleName(item.customerName)}</p>
                  <StatusBadge status={item.status} />
                </div>
                <p className="min-w-0 truncate text-[11px] text-slate-500">{item.callNumber}ª chamada · {item.campaign}</p>
                <p className="min-w-0 break-words text-[11px] text-slate-500">{phoneDisplay.show(item.phone) || "Sem telefone"} · {money(item.amount)} · {brDateTime(item.readAt ?? item.deliveredAt ?? item.sentAt ?? item.failedAt ?? item.createdAt)}</p>
                {item.reason && <p className="min-w-0 break-words text-[11px] text-[#b4521f] dark:text-[#F7915E]">{item.reason}</p>}
              </li>
            ))}
          </ul>
          {/* Desktop: tabela */}
          <div className={`${cardClass} hidden overflow-x-auto p-0 md:block`}>
            <table className="w-full min-w-[860px] text-left text-xs">
              <thead className="border-b border-slate-100 text-[11px] uppercase tracking-wide text-slate-500 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-3 font-semibold">Cliente</th>
                  <th className="px-3 py-3 font-semibold">Campanha</th>
                  <th className="px-3 py-3 font-semibold">Telefone</th>
                  <th className="px-3 py-3 font-semibold">Títulos</th>
                  <th className="px-3 py-3 text-right font-semibold">Valor</th>
                  <th className="px-3 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Quando</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.items.map((item) => (
                  <tr key={item.id} className="align-top">
                    <td className="max-w-[220px] px-4 py-2.5"><p className="truncate font-semibold text-slate-900 dark:text-white">{titleName(item.customerName)}</p><p className="text-[11px] text-slate-400">{maskCpf(item.cpf)}</p></td>
                    <td className="max-w-[200px] px-3 py-2.5"><p className="truncate text-slate-700 dark:text-slate-200">{item.campaign}</p><p className="text-[11px] text-slate-400">{item.callNumber}ª chamada</p></td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">{phoneDisplay.show(item.phone) || "-"}</td>
                    <td className="max-w-[160px] px-3 py-2.5"><p className="truncate font-mono text-[11px] text-slate-500">{item.titleRefs || "-"}</p></td>
                    <td className="px-3 py-2.5 text-right font-semibold text-slate-800 dark:text-white">{money(item.amount)}</td>
                    <td className="max-w-[240px] px-3 py-2.5"><StatusBadge status={item.status} />{item.reason && <p className="mt-1 line-clamp-2 break-words text-[11px] text-slate-400">{item.reason}</p>}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-[11px] text-slate-500">
                      <p>Criado {brDateTime(item.createdAt)}</p>
                      {item.sentAt && <p>Enviado {brDateTime(item.sentAt)}</p>}
                      {item.deliveredAt && <p>Entregue {brDateTime(item.deliveredAt)}</p>}
                      {item.readAt && <p>Lido {brDateTime(item.readAt)}</p>}
                      {item.failedAt && <p>Falha {brDateTime(item.failedAt)}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
            <span>{data.total} registro(s)</span>
            <div className="flex items-center gap-2">
              <button type="button" className={ghostButton} disabled={page <= 1} onClick={() => setPage((value) => value - 1)} aria-label="Página anterior"><ChevronLeft className="h-3.5 w-3.5" /></button>
              <span>{page} / {pages}</span>
              <button type="button" className={ghostButton} disabled={page >= pages} onClick={() => setPage((value) => value + 1)} aria-label="Próxima página"><ChevronRight className="h-3.5 w-3.5" /></button>
            </div>
          </div>
        </>
      )}
    </main>
  );
}
