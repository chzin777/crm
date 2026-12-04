"use client";

import { useEffect, useMemo, useState } from "react";
import { Copy, PhoneOff, Search } from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useToast } from "@/components/ToastProvider";
import { formatPhoneIntl } from "@/lib/chat/phone";
import { usePhoneDisplay } from "@/hooks/usePhoneDisplay";
import { NPS_SEGMENTS, type NpsSegmentId } from "@/lib/nps-segments";

type FailedItem = {
  id: string; phone: string | null; contactId: string | null; name: string | null; customerKind: "cliente" | "lead" | null;
  at: string; segment: NpsSegmentId | null; reason: string; code: number | null; bothVariants: boolean; technical: string | null;
};

const when = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
const segmentLabel = (id: NpsSegmentId | null) => NPS_SEGMENTS.find((item) => item.id === id)?.label ?? "NPS";

/** Números em que o envio do NPS falhou (de um motivo ou de todos), com busca e cópia do número. */
export function NpsFailuresDialog({ period, segment, group, onClose }: {
  period: string;
  segment: NpsSegmentId | null;
  group: { key: string; title: string; hint?: string } | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const phoneDisplay = usePhoneDisplay();
  const [items, setItems] = useState<FailedItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [term, setTerm] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ period, ...(segment ? { segment } : {}), ...(group ? { key: group.key } : {}) });
    fetch(`/api/nps/failures?${params.toString()}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as { data?: { total: number; items: FailedItem[] }; error?: string } | null;
        if (!response.ok || !body?.data) throw new Error(body?.error ?? "Não foi possível carregar os números com falha.");
        setItems(body.data.items);
        setTotal(body.data.total);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Não foi possível carregar os números com falha.");
      });
    return () => controller.abort();
  }, [period, segment, group]);

  const filtered = useMemo(() => {
    const query = term.trim().toLowerCase();
    const digits = query.replace(/\D/g, "");
    return (items ?? []).filter((item) => !query
      || (item.name ?? "").toLowerCase().includes(query)
      || (digits.length >= 3 && (item.phone ?? "").includes(digits))
      || item.reason.toLowerCase().includes(query));
  }, [items, term]);

  const copy = async (phone: string) => {
    try {
      await navigator.clipboard.writeText(phone.replace(/\D/g, ""));
      toast.success("Número copiado", formatPhoneIntl(phone));
    } catch {
      toast.error("Não foi possível copiar o número.");
    }
  };

  return (
    <EntityDialog
      titleId="nps-failures-title"
      title={group ? `Falhas: ${group.title}` : "Números com falha no envio"}
      description={`${group?.hint ? `${group.hint} ` : ""}${segment ? `Pesquisa: ${segmentLabel(segment)}.` : "Todas as pesquisas."}`}
      size="panel"
      onClose={onClose}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
          <label className="relative block flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input type="search" value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Buscar por nome, número ou motivo" aria-label="Buscar números com falha" className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]" />
          </label>
          <span className="shrink-0 text-xs tabular-nums text-slate-500 dark:text-slate-400">{items ? `${filtered.length} de ${total} falha${total === 1 ? "" : "s"}` : ""}</span>
        </div>

        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700">
          {error ? (
            <p role="alert" className="p-4 text-sm text-red-700 dark:text-red-300">{error}</p>
          ) : !items ? (
            <div className="grid min-h-40 place-items-center"><LoadingSpinner label="Carregando números..." /></div>
          ) : filtered.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <PhoneOff className="mx-auto h-5 w-5 text-slate-400" />
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{items.length ? "Nenhum número com essa busca." : "Nenhuma falha neste período."}</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((item) => (
                <li key={item.id} className="min-w-0 space-y-1.5 px-3 py-3 sm:px-4">
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-semibold text-slate-900 dark:text-white">{item.name ?? "Contato não identificado"}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums text-slate-600 dark:text-slate-300">
                        {item.phone ? phoneDisplay.show(item.phone, formatPhoneIntl) : "Sem número"}
                        <span className="text-[10px] text-slate-400">{when(item.at)}</span>
                      </p>
                    </div>
                    {item.phone && phoneDisplay.canSeeFull && (
                      <button type="button" onClick={() => void copy(item.phone!)} aria-label={`Copiar número ${formatPhoneIntl(item.phone)}`} title="Copiar número" className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-slate-200 text-slate-500 hover:border-[#002187] hover:text-[#002187] dark:border-slate-700 dark:text-slate-300 dark:hover:border-[#C4D600] dark:hover:text-[#C4D600]">
                        <Copy className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="rounded-full bg-[#002187]/10 px-2 py-0.5 font-semibold text-[#002187] dark:bg-[#C4D600]/15 dark:text-[#C4D600]">{segmentLabel(item.segment)}</span>
                    {item.customerKind && <span className={`rounded-full px-2 py-0.5 font-semibold ${item.customerKind === "cliente" ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" : "bg-[#F7915E]/15 text-[#9a3d12] dark:text-[#F7915E]"}`}>{item.customerKind === "cliente" ? "Cliente" : "Lead (sem compra)"}</span>}
                    {!group && <span className="rounded-full bg-red-50 px-2 py-0.5 font-semibold text-red-700 dark:bg-red-500/15 dark:text-red-300">{item.reason}</span>}
                    {item.bothVariants && <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">Testado com e sem o 9º dígito</span>}
                  </div>
                  {item.technical && <p className="break-words text-[10px] text-slate-400" title="Detalhe técnico da Meta">{item.code ? `Erro ${item.code} · ` : ""}{item.technical}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </EntityDialog>
  );
}
