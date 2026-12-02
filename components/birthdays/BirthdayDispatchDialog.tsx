"use client";

import { useEffect, useState } from "react";
import { Clock3, Paperclip, RefreshCw } from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { CampaignMetricsPanel } from "@/components/CampaignMetricsPanel";
import { CampaignRecipientsLog } from "@/components/CampaignRecipientsLog";
import { CampaignDetailsLayout, CampaignFunnelCards, CampaignProgressBar } from "@/components/campaign-details/CampaignDetailParts";
import type { BirthdayDispatch, BirthdayDispatchContent } from "@/lib/birthdays-db";

const int = (value: number) => value.toLocaleString("pt-BR");
const when = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
const CATEGORY_LABEL: Record<string, string> = { MARKETING: "Marketing", UTILITY: "Utilidade", AUTHENTICATION: "Autenticação" };
const POLL_MS = 5_000;

type Status = "Enviando" | "Pausado" | "Cancelado" | "Falha" | "Concluído";
/** Mesmas cores de status do modal de campanha (/campanhas). */
const STATUS_STYLE: Record<Status, string> = {
  Enviando: "bg-[#002187]/10 text-[#002187] dark:bg-[#002187]/30 dark:text-[#C4D600]",
  Pausado: "bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300",
  Cancelado: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
  Falha: "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300",
  Concluído: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300",
};
const statusOf = (item: BirthdayDispatch): Status => {
  if (item.status === "running") return "Enviando";
  if (item.status === "paused") return "Pausado";
  if (item.status === "cancelled") return "Cancelado";
  if (item.sent === 0 && item.failed > 0) return "Falha";
  return "Concluído";
};

type Detail = { dispatch: BirthdayDispatch; content: BirthdayDispatchContent };

/**
 * Detalhe de um disparo de aniversário com a mesma estrutura do modal de campanha de /campanhas
 * (CampaignDetailsLayout): andamento e funil, conteúdo enviado, custos e vendas, destinatários com status e resposta.
 */
export function BirthdayDispatchDialog({ dispatchId, onClose }: { dispatchId: string; onClose: () => void }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const load = async () => {
      try {
        const response = await fetch(`/api/aniversariantes/disparos/${encodeURIComponent(dispatchId)}`, { cache: "no-store" });
        const body = (await response.json().catch(() => null)) as { data?: Detail; error?: string } | null;
        if (cancelled) return;
        if (!response.ok || !body?.data) {
          setError(body?.error ?? "Não foi possível carregar o disparo.");
          return;
        }
        setError("");
        setDetail(body.data);
        // Ainda enviando: atualiza sozinho (a lista de destinatários também, pelo modo ao vivo).
        if (body.data.dispatch.status === "running") timer = setTimeout(load, POLL_MS);
      } catch {
        if (!cancelled) setError("Não foi possível carregar o disparo.");
      }
    };
    void load();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [dispatchId]);

  const dispatch = detail?.dispatch;
  const content = detail?.content;
  const status = dispatch ? statusOf(dispatch) : null;
  const processed = dispatch ? Math.max(0, dispatch.total - dispatch.pending) : 0;
  const category = dispatch?.templateCategory ? CATEGORY_LABEL[dispatch.templateCategory.toUpperCase()] ?? dispatch.templateCategory : null;

  return (
    <EntityDialog
      titleId="birthday-dispatch-details"
      title={dispatch?.name ?? "Disparo de aniversário"}
      description="Acompanhe o envio, o funil de conversão e o status de cada contato."
      size="2xl"
      onClose={onClose}
    >
      {!dispatch || !content || !status ? (
        error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">{error}</p>
          : <div className="flex flex-1 items-center justify-center py-14"><LoadingSpinner label="Carregando disparo..." /></div>
      ) : (
        <CampaignDetailsLayout
          main={<>
            <section aria-label="Andamento do disparo" className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${STATUS_STYLE[status]}`}>{status === "Enviando" && <RefreshCw className="h-3 w-3 animate-spin" />}{status}</span>
              </div>
              <div className="mt-3 space-y-1.5">
                <CampaignProgressBar percent={dispatch.total > 0 ? Math.round((processed / dispatch.total) * 100) : 0} tone={dispatch.status === "paused" ? "paused" : "default"} />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {int(processed)} de {int(dispatch.total)} contatos processados · {int(dispatch.sent)} enviadas · {int(dispatch.failed)} falhas
                  {dispatch.pending > 0 && ` · ${int(dispatch.pending)} na fila`}
                </p>
              </div>
              <CampaignFunnelCards sent={dispatch.sent} delivered={dispatch.delivered} read={dispatch.read} replied={dispatch.replied} />
            </section>

            <section aria-label="Conteúdo enviado" className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Conteúdo enviado</p>
              <dl className="grid gap-2 text-xs sm:grid-cols-2">
                <div className="min-w-0"><dt className="text-[10px] font-semibold uppercase text-slate-400">Público</dt><dd className="mt-0.5 break-words text-slate-700 dark:text-slate-200">Aniversariantes · {int(dispatch.total)} contato{dispatch.total === 1 ? "" : "s"}</dd></div>
                <div className="min-w-0"><dt className="text-[10px] font-semibold uppercase text-slate-400">Modelo</dt><dd className="mt-0.5 break-words text-slate-700 dark:text-slate-200">{content.templateName ? `${content.templateName} (${content.templateLanguage ?? "—"})${category ? ` · ${category}` : ""}` : "Mensagem livre"}</dd></div>
              </dl>
              {(content.text || content.headerImageUrl) && (
                <div className="flex justify-end rounded-xl bg-slate-100 p-3 dark:bg-slate-900/60">
                  <div className="w-fit max-w-[90%] space-y-2 rounded-xl rounded-br-sm bg-[#C4D600]/20 p-2.5 text-sm text-[#051647] shadow-sm dark:bg-[#C4D600]/15 dark:text-slate-100">
                    {content.headerImageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element -- imagem hospedada pela Meta
                      <img src={content.headerImageUrl} alt="Imagem do cabeçalho do modelo" className="aspect-[1.91/1] w-72 max-w-full rounded-lg object-cover" />
                    )}
                    {content.text && <p className="whitespace-pre-wrap break-words">{content.text}</p>}
                  </div>
                </div>
              )}
              {content.attachments > 0 && <p className="text-[11px] text-slate-500 dark:text-slate-400"><Paperclip className="mr-1 inline h-3 w-3" />{int(content.attachments)} arquivo(s) anexado(s)</p>}
            </section>

            <section aria-label="Custos, funil e vendas" className="space-y-2">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Custos, conversão e vendas no ERP</p>
              <CampaignMetricsPanel type="bulk" id={dispatch.id} />
            </section>
          </>}
          recipients={<CampaignRecipientsLog campaignId={`bulk:${dispatch.id}`} live={dispatch.status === "running"} />}
          footer={
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex items-center gap-1.5 text-[11px] text-slate-400"><Clock3 className="h-3.5 w-3.5" />Disparado em {when(dispatch.createdAt)}{dispatch.userName ? ` por ${dispatch.userName}` : ""}{dispatch.finishedAt ? ` · concluído em ${when(dispatch.finishedAt)}` : ""}</span>
            </div>
          }
        />
      )}
    </EntityDialog>
  );
}
