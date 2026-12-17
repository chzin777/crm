"use client";

import { useCallback, useEffect, useState } from "react";
import { ListFilter, Search, ShoppingBag } from "lucide-react";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useToast } from "@/components/ToastProvider";
import { EmptyState, FilterSelect, Pagination, cardClass } from "@/components/dashboard/DashboardKit";
import { api, inputClass } from "@/components/brasil-points/shared";
import { SITE_REFERRAL_STATUSES, SITE_STATUS_LABELS, type SiteReferralItem, type SiteReferralStatus } from "@/lib/referrals/ecommerce";
import { brl } from "@/components/referrals/types";

type Page = { total: number; page: number; pageSize: number; totals: { orders: number; sold: number; discounts: number; credits: number }; items: SiteReferralItem[] };

const STATUS_TONE: Record<SiteReferralStatus, string> = {
  awaiting_payment: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300",
  paid: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  released: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  used: "bg-[#051647] text-white dark:bg-white/15",
  expired: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  canceled: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300",
};

const day = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

/** Indicações feitas pelos links da loja virtual. Só consulta: o site calcula os valores e libera o crédito sozinho. */
export function SiteReferralsTab() {
  const toast = useToast();
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => { setQuery(search.trim()); setPage(1); }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(() => {
    const params = new URLSearchParams({ page: String(page) });
    if (status) params.set("status", status);
    if (query) params.set("q", query);
    return api<Page>(`/api/indicacoes/site?${params}`).then(setData).catch((error: Error) => toast.error("Indicações do site", error.message));
  }, [status, query, page, toast]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="min-w-0 space-y-3">
      <p className="text-sm text-slate-500 dark:text-slate-400">Compras feitas no site com o link de um cliente. Aqui é só para acompanhar: o site libera o crédito sozinho, e os valores são editados no painel do site, em <b>Marketing, Indique e ganhe</b>.</p>

      {data && data.totals.orders > 0 && (
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            ["Compras", data.totals.orders.toLocaleString("pt-BR")],
            ["Vendido (pago)", brl(data.totals.sold)],
            ["Descontos aos amigos", brl(data.totals.discounts)],
            ["Créditos liberados", brl(data.totals.credits)],
          ].map(([label, value]) => (
            <div key={label} className={`${cardClass} min-w-0 p-4`}>
              <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
              <dd className="mt-1 break-words text-lg font-bold text-[#051647] dark:text-white">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 basis-56">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nome, código ou cupom" aria-label="Buscar indicação do site" className={`${inputClass} pl-9`} />
        </label>
        <FilterSelect icon={ListFilter} label="Situação" allLabel="Todas as situações" value={status} onChange={(value) => { setStatus(value); setPage(1); }} options={SITE_REFERRAL_STATUSES.map((item) => ({ value: item, label: SITE_STATUS_LABELS[item] }))} />
      </div>

      {!data ? <div className="flex justify-center py-12"><LoadingSpinner label="Carregando..." size={28} /></div> : data.items.length === 0 ? (
        <section className={`${cardClass} p-6`}>
          <EmptyState icon={ShoppingBag} title={status || query ? "Nada encontrado" : "Nenhuma indicação do site ainda"} text={status || query ? "Tente outro nome ou outra situação." : "Quando alguém comprar no site pelo link de um cliente, a compra aparece aqui. O programa precisa estar ligado no painel do site."} />
        </section>
      ) : (
        <ul className="grid min-w-0 gap-3 xl:grid-cols-2">
          {data.items.map((item) => (
            <li key={item.orderId} className={`${cardClass} min-w-0 space-y-3 p-4`}>
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-bold text-[#051647] dark:text-white">{item.referredName || "Comprador sem nome"}</p>
                  <p className="break-words text-xs text-slate-500 dark:text-slate-400">Indicado por <b className="text-slate-700 dark:text-slate-200">{item.referrerName || "—"}</b> · código {item.code}</p>
                </div>
                <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_TONE[item.status]}`}>{SITE_STATUS_LABELS[item.status]}</span>
              </div>
              {item.products.length > 0 && <p className="break-words text-xs text-slate-600 dark:text-slate-300">{item.products.join(", ")}</p>}
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs text-slate-500 dark:text-slate-400 sm:grid-cols-4">
                <div><dt>Data</dt><dd className="font-medium text-slate-700 dark:text-slate-200">{day(item.orderedAt)}</dd></div>
                <div><dt>Compra</dt><dd className="font-medium text-slate-700 dark:text-slate-200">{brl(item.total)}</dd></div>
                <div><dt>Desconto do amigo</dt><dd className="font-medium text-slate-700 dark:text-slate-200">{brl(item.discount)}</dd></div>
                <div><dt>Crédito de quem indicou</dt><dd className="font-medium text-slate-700 dark:text-slate-200">{brl(item.rewardAmount)}</dd></div>
              </dl>
              {item.rewardCode && (
                <p className="break-words rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:bg-white/[0.04] dark:text-slate-400">
                  Cupom <b className="font-mono text-slate-700 dark:text-slate-200">{item.rewardCode}</b>{item.status === "released" && item.rewardExpiresAt ? ` · vale até ${day(item.rewardExpiresAt)}` : ""}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {data && data.total > data.pageSize && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} noun="indicações" onChange={setPage} />}
    </div>
  );
}
