"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, Ban, Filter, Gift, ListFilter, MessageSquare, RefreshCw, Search, Send, ShieldCheck, Ticket, UserRound } from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useToast } from "@/components/ToastProvider";
import { usePermissions } from "@/hooks/usePermissions";
import { EmptyState, FilterSelect, Pagination, cardClass } from "@/components/dashboard/DashboardKit";
import { api, ghostButton, inputClass, labelClass, primaryButton } from "@/components/brasil-points/shared";
import { usePhoneDisplay } from "@/hooks/usePhoneDisplay";
import { FUNNEL_STEPS, REFERRAL_STATUSES, STATUS_LABELS, stepIndex, type ReferralStatus } from "@/lib/referrals/shared";
import { brl, fmtDateTime, type Campaign, type ReferralItem } from "@/components/referrals/types";

type Page = { total: number; page: number; pageSize: number; items: ReferralItem[] };
type Redeem = { item: ReferralItem; side: "referrer" | "referred" };

const STATUS_TONE: Record<string, string> = {
  CLICADO: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300",
  LEAD_ATENDIDO: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  AGUARDANDO_COMPRA: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300",
  CONVERTIDO_VALIDADO: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  PREMIO_LIBERADO: "bg-[#C4D600]/30 text-[#051647] dark:bg-[#C4D600]/15 dark:text-[#C4D600]",
  PREMIO_RESGATADO: "bg-[#051647] text-white dark:bg-white/15",
  EXPIRADO: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  CANCELADO: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300",
};

const NOTIFY_LABEL: Record<string, string> = { enviado: "Aviso enviado", falhou: "Aviso falhou", sem_modelo: "Sem modelo de aviso", opt_out: "Indicador em opt-out", numero_invalido: "Número sem WhatsApp", sem_telefone: "Indicador sem telefone" };

export function StatusPill({ status }: { status: string }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_TONE[status] ?? STATUS_TONE.CLICADO}`}>{STATUS_LABELS[status as ReferralStatus] ?? status}</span>;
}

/** Barrinha do funil da indicação (etapas cumpridas em destaque). */
function MiniFunnel({ status }: { status: string }) {
  const index = stepIndex(status);
  return (
    <div className="flex items-center gap-1" aria-label={`Etapa: ${STATUS_LABELS[status as ReferralStatus] ?? status}`}>
      {FUNNEL_STEPS.map((step, position) => (
        <span key={step} title={STATUS_LABELS[step]} className={`h-1.5 w-5 rounded-full sm:w-7 ${index >= position ? "bg-[#002187] dark:bg-[#C4D600]" : "bg-slate-200 dark:bg-white/10"}`} />
      ))}
    </div>
  );
}

function RewardLine({ label, prize, code, note, redeemedAt, redeemedBy, canRedeem, onRedeem }: { label: string; prize: string; code: string | null; note?: string | null; redeemedAt: string | null; redeemedBy: string | null; canRedeem: boolean; onRedeem: () => void }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 dark:bg-white/[0.04]">
      <Gift className="h-4 w-4 shrink-0 text-[#F7915E]" />
      <div className="min-w-0 flex-1">
        <p className="break-words text-xs font-semibold text-slate-700 dark:text-slate-200">{label}: <span className="font-normal">{prize}</span></p>
        {code ? (
          <p className="break-words text-[11px] text-slate-500 dark:text-slate-400">Código <b className="font-mono text-slate-700 dark:text-slate-200">{code}</b>{redeemedAt ? ` · resgatado em ${fmtDateTime(redeemedAt)} por ${redeemedBy ?? "—"}` : " · aguardando resgate"}</p>
        ) : note ? <p className="break-words text-[11px] text-amber-600 dark:text-amber-300">{note}</p> : <p className="text-[11px] text-slate-400">Liberado após a compra validada</p>}
      </div>
      {code && !redeemedAt && canRedeem && <button type="button" onClick={onRedeem} className={ghostButton}><BadgeCheck className="h-3.5 w-3.5" />Dar baixa</button>}
      {redeemedAt && <BadgeCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-label="Resgatado" />}
    </div>
  );
}

/** Painel de indicações: filtros, funil de cada uma, prêmios com baixa (usuário + data/hora) e ações da gestão. */
export function ReferralsTab({ campaigns }: { campaigns: Campaign[] }) {
  const toast = useToast();
  const { can } = usePermissions();
  const phoneDisplay = usePhoneDisplay();
  const canManage = can("indicacoes.resgates");
  const [campaignId, setCampaignId] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [redeem, setRedeem] = useState<Redeem | null>(null);
  const [cancel, setCancel] = useState<ReferralItem | null>(null);
  const [reason, setReason] = useState("");
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => { setQuery(search.trim()); setPage(1); }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(() => {
    const params = new URLSearchParams({ page: String(page) });
    if (campaignId) params.set("campaignId", campaignId);
    if (status) params.set("status", status);
    if (query) params.set("q", query);
    return api<Page>(`/api/indicacoes/referrals?${params}`).then(setData).catch((error: Error) => toast.error("Indicações", error.message));
  }, [campaignId, status, query, page, toast]);
  useEffect(() => {
    void load();
  }, [load]);

  const act = async (item: ReferralItem, action: string, extra: Record<string, unknown> = {}, success = "Pronto") => {
    setBusy(item.id);
    try {
      const result = await api<{ converted?: boolean; status?: string; error?: string }>(`/api/indicacoes/referrals/${item.id}`, { method: "PATCH", body: JSON.stringify({ action, ...extra }) });
      if (action === "validate") toast[result?.converted ? "success" : "error"](result?.converted ? "Compra validada" : "Nenhuma compra válida ainda", result?.converted ? undefined : "Nenhum pedido no VMSet atende à regra até agora.");
      else if (action === "notify") toast[result?.status === "enviado" ? "success" : "error"](result?.status === "enviado" ? "Aviso enviado ao indicador" : "Aviso não enviado", result?.error ?? undefined);
      else toast.success(success);
      setRedeem(null);
      setCancel(null);
      setReason("");
      void load();
    } catch (error) {
      toast.error("Não foi possível concluir", (error as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const syncNow = async () => {
    setSyncing(true);
    try {
      const result = await api<{ expired: number; waiting: number; converted: number }>("/api/indicacoes/sync", { method: "POST" });
      toast.success("Validação concluída", `${result.converted} compra(s) validada(s), ${result.expired} expirada(s).`);
      void load();
    } catch (error) {
      toast.error("Validação", (error as Error).message);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="min-w-0 space-y-3">
      <p className="text-sm text-slate-500 dark:text-slate-400">Cada cartão é um amigo indicado. Quando a compra dele é confirmada, aparecem os dois prêmios: confira o código com o cliente e clique em <b>Dar baixa</b> ao entregar.</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 basis-56">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nome, telefone ou código" aria-label="Buscar indicação" className={`${inputClass} pl-9`} />
        </label>
        <FilterSelect icon={Filter} label="Campanha" allLabel="Todas as campanhas" value={campaignId} onChange={(value) => { setCampaignId(value); setPage(1); }} options={campaigns.map((item) => ({ value: item.id, label: item.name }))} />
        <FilterSelect icon={ListFilter} label="Etapa" allLabel="Todas as etapas" value={status} onChange={(value) => { setStatus(value); setPage(1); }} options={[{ value: "pendentes", label: "Prêmio para entregar" }, ...REFERRAL_STATUSES.map((item) => ({ value: item, label: STATUS_LABELS[item] }))]} />
        {canManage && <button type="button" onClick={() => void syncNow()} disabled={syncing} className={ghostButton} title="Cruza agora as indicações em aberto com as vendas do VMSet"><RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />Buscar compras agora</button>}
      </div>

      {!data ? <div className="flex justify-center py-12"><LoadingSpinner label="Carregando..." size={28} /></div> : data.items.length === 0 ? (
        <section className={`${cardClass} p-6`}><EmptyState icon={Gift} title="Nenhuma indicação aqui" text="Quando um amigo chamar a loja no WhatsApp pelo link, ele aparece aqui." /></section>
      ) : (
        <ul className="grid min-w-0 gap-3 xl:grid-cols-2">
          {data.items.map((item) => {
            const referredName = item.referred?.name || item.referredName || (item.referredPhone ? phoneDisplay.show(item.referredPhone) : "Indicado sem cadastro");
            const open = ["CLICADO", "LEAD_ATENDIDO", "AGUARDANDO_COMPRA"].includes(item.status);
            const showRewards = ["PREMIO_LIBERADO", "PREMIO_RESGATADO", "CONVERTIDO_VALIDADO"].includes(item.status);
            return (
              <li key={item.id} className={`${cardClass} min-w-0 space-y-3 p-4`}>
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-bold text-[#051647] dark:text-white">{referredName}</p>
                    <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-slate-500 dark:text-slate-400"><UserRound className="h-3.5 w-3.5 shrink-0" />Indicado por <b className="break-words text-slate-700 dark:text-slate-200">{item.referrer?.name ?? "—"}</b></p>
                    <p className="break-words text-[11px] text-slate-400">{item.campaignName} · código {item.code}</p>
                  </div>
                  <StatusPill status={item.status} />
                </div>
                <MiniFunnel status={item.status} />
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 sm:grid-cols-3">
                  <div><dt>Chegou no WhatsApp</dt><dd className="font-medium text-slate-700 dark:text-slate-200">{fmtDateTime(item.leadAt)}</dd></div>
                  <div><dt>{open ? "Expira em" : "Prazo"}</dt><dd className="font-medium text-slate-700 dark:text-slate-200">{fmtDateTime(item.expiresAt)}</dd></div>
                  {item.orderReference && <div className="col-span-2 sm:col-span-1"><dt>Compra validada</dt><dd className="break-words font-medium text-slate-700 dark:text-slate-200">{item.orderAmount !== null ? brl(item.orderAmount) : ""} · {item.orderReference}</dd></div>}
                </dl>
                {item.statusReason && <p className="break-words rounded-lg bg-amber-50 px-3 py-1.5 text-[11px] text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">{item.statusReason}</p>}
                {showRewards && (
                  <div className="space-y-2">
                    <RewardLine label="Quem indicou ganha" prize={item.referrerPrize} code={item.referrerRewardCode} note={item.referrerRewardNote} redeemedAt={item.referrerRedeemedAt} redeemedBy={item.referrerRedeemedBy} canRedeem={canManage} onRedeem={() => setRedeem({ item, side: "referrer" })} />
                    <RewardLine label="O amigo ganha" prize={item.referredPrize} code={item.referredRewardCode} redeemedAt={item.referredRedeemedAt} redeemedBy={item.referredRedeemedBy} canRedeem={canManage} onRedeem={() => setRedeem({ item, side: "referred" })} />
                    {item.notifyStatus && <p className={`text-[11px] ${item.notifyStatus === "enviado" ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-300"}`} title={item.notifyError ?? undefined}>{NOTIFY_LABEL[item.notifyStatus] ?? item.notifyStatus}{item.notifiedAt ? ` em ${fmtDateTime(item.notifiedAt)}` : ""}{item.notifyError && item.notifyStatus !== "enviado" ? `: ${item.notifyError}` : ""}</p>}
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {item.conversationId && <Link href={`/chat?c=${item.conversationId}`} className={ghostButton}><MessageSquare className="h-3.5 w-3.5" />Conversa</Link>}
                  {canManage && open && item.status !== "CLICADO" && <button type="button" disabled={busy === item.id} onClick={() => void act(item, "validate")} className={ghostButton}><ShieldCheck className="h-3.5 w-3.5" />Validar compra</button>}
                  {canManage && item.status === "CONVERTIDO_VALIDADO" && <button type="button" disabled={busy === item.id} onClick={() => void act(item, "release", {}, "Prêmios liberados")} className={ghostButton}><Ticket className="h-3.5 w-3.5" />Liberar prêmios</button>}
                  {canManage && item.referrerRewardCode && item.notifyStatus !== "enviado" && <button type="button" disabled={busy === item.id} onClick={() => void act(item, "notify")} className={ghostButton}><Send className="h-3.5 w-3.5" />Avisar quem indicou</button>}
                  {canManage && !["PREMIO_RESGATADO", "CANCELADO"].includes(item.status) && <button type="button" onClick={() => setCancel(item)} className={ghostButton}><Ban className="h-3.5 w-3.5" />Cancelar</button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {data && data.total > data.pageSize && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} noun="indicações" onChange={setPage} />}

      {redeem && (
        <EntityDialog titleId="ref-redeem" title="Dar baixa no prêmio" description="Registra a entrega ou o uso do prêmio com o seu usuário e a data/hora." onClose={() => setRedeem(null)} size="sm">
          <div className="space-y-3">
            <div className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-white/[0.04]">
              <p className="font-semibold text-[#051647] dark:text-white">{redeem.side === "referrer" ? redeem.item.referrer?.name ?? "Indicador" : redeem.item.referred?.name || redeem.item.referredName || "Indicado"}</p>
              <p className="break-words text-xs text-slate-500 dark:text-slate-400">{redeem.side === "referrer" ? redeem.item.referrerPrize : redeem.item.referredPrize}</p>
              <p className="mt-1 font-mono text-xs text-slate-700 dark:text-slate-200">{redeem.side === "referrer" ? redeem.item.referrerRewardCode : redeem.item.referredRewardCode}</p>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Confira o código com o cliente antes de confirmar. A baixa não pode ser desfeita.</p>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setRedeem(null)} className={ghostButton}>Voltar</button><button type="button" disabled={busy === redeem.item.id} onClick={() => void act(redeem.item, redeem.side === "referrer" ? "redeem_referrer" : "redeem_referred", {}, "Baixa registrada")} className={primaryButton}><BadgeCheck className="h-4 w-4" />Confirmar baixa</button></div>
          </div>
        </EntityDialog>
      )}

      {cancel && (
        <EntityDialog titleId="ref-cancel" title="Cancelar indicação" description="A indicação sai do funil e nenhum prêmio pendente pode mais ser resgatado." onClose={() => setCancel(null)} size="sm">
          <form onSubmit={(event) => { event.preventDefault(); if (reason.trim()) void act(cancel, "cancel", { reason: reason.trim() }, "Indicação cancelada"); }} className="space-y-3">
            <label className="block space-y-1"><span className={labelClass}>Motivo</span><textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} className={`${inputClass} h-auto py-2`} placeholder="Ex.: compra devolvida, indicação duplicada..." required /></label>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setCancel(null)} className={ghostButton}>Voltar</button><button type="submit" disabled={busy === cancel.id} className={primaryButton}>Cancelar indicação</button></div>
          </form>
        </EntityDialog>
      )}
    </div>
  );
}
