"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, CircleSlash, Factory, Glasses, PackageCheck, Receipt, Store, Truck, type LucideIcon } from "lucide-react";
import { LENS_STAGE_LABEL, type CustomerLabOrder, type LensStage } from "@/lib/unilentes/customer-lab";
import { formatContactDate } from "@/components/contacts/ContactPurchaseHistory";

type LensesState = { contactId: string; status: "ok" | "no_cpf" | "unavailable"; orders: CustomerLabOrder[]; factoryAvailable: boolean };

const STAGE_STYLE: Record<LensStage, { icon: LucideIcon; badge: string }> = {
  producao: { icon: Factory, badge: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300" },
  a_caminho: { icon: Truck, badge: "bg-blue-50 text-[#002187] dark:bg-blue-500/10 dark:text-blue-300" },
  na_loja: { icon: PackageCheck, badge: "bg-[#C4D600]/20 text-[#051647] dark:bg-[#C4D600]/15 dark:text-[#C4D600]" },
  entregue: { icon: CheckCircle2, badge: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
  cancelado: { icon: CircleSlash, badge: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300" },
};

function StageBadge({ stage }: { stage: LensStage }) {
  const { icon: Icon, badge } = STAGE_STYLE[stage];
  return <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${badge}`}><Icon className="h-3 w-3" />{LENS_STAGE_LABEL[stage]}</span>;
}

function Empty({ text }: { text: string }) {
  return (
    <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center dark:border-slate-700">
      <Glasses className="mx-auto h-5 w-5 text-slate-400" />
      <p className="mt-2 text-xs font-medium text-slate-600 dark:text-slate-300">{text}</p>
    </div>
  );
}

/** Aba Lentes: OS de laboratório do VMSet com o andamento de cada lente na Unilentes. Usada na ficha completa e no modal do /chat. */
export function ContactLensesTab({ contactId }: { contactId: string }) {
  const [state, setState] = useState<LensesState | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/contacts/${encodeURIComponent(contactId)}/lenses`, { signal: controller.signal })
      .then((res) => res.json())
      .then((result: Partial<LensesState>) => setState({ contactId, status: result.status ?? "unavailable", orders: Array.isArray(result.orders) ? result.orders : [], factoryAvailable: result.factoryAvailable !== false }))
      .catch(() => {
        if (!controller.signal.aborted) setState({ contactId, status: "unavailable", orders: [], factoryAvailable: false });
      });
    return () => controller.abort();
  }, [contactId]);

  const current = state?.contactId === contactId ? state : null;

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Lentes no laboratório</h3>
      {current === null ? (
        <div className="space-y-2" aria-busy="true" aria-label="Carregando lentes">
          {Array.from({ length: 2 }, (_, index) => <div key={index} className="h-24 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />)}
        </div>
      ) : current.status === "no_cpf" ? (
        <Empty text="Cadastre o CPF do cliente para ver as lentes." />
      ) : current.status === "unavailable" ? (
        <Empty text="Não foi possível consultar o VMSet agora. Tente de novo em instantes." />
      ) : current.orders.length === 0 ? (
        <Empty text="Nenhuma OS de laboratório nos últimos 12 meses." />
      ) : (
        <>
          {!current.factoryAvailable && (
            <p className="flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />A Unilentes não respondeu: status mostrado só pelo VMSet.
            </p>
          )}
          <div className="space-y-2">
            {current.orders.map((order) => (
              <div key={order.order} className="min-w-0 rounded-lg border border-slate-100 bg-slate-50/50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-xs font-bold text-slate-900 dark:text-white">{order.summary}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1"><Receipt className="h-3 w-3" />OS {order.order}{order.issuedAt ? ` · venda em ${formatContactDate(order.issuedAt)}` : ""}</span>
                      {order.store && <span className="inline-flex min-w-0 items-center gap-1 break-words"><Store className="h-3 w-3 shrink-0" />{order.store}</span>}
                    </p>
                  </div>
                  <StageBadge stage={order.stage} />
                </div>
                <ul className="mt-2 space-y-1.5 border-t border-slate-100 pt-2 dark:border-slate-800">
                  {order.lenses.map((lens) => (
                    <li key={`${lens.protocol}-${lens.labOrder ?? ""}`} className="flex min-w-0 items-start justify-between gap-3 text-[11px]">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-slate-800 dark:text-slate-100">
                          {lens.protocol}
                          {lens.labOrder && <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">Pedido Unilentes {lens.labOrder}</span>}
                        </p>
                        <p className={`break-words ${lens.late ? "font-semibold text-red-600 dark:text-red-300" : "text-slate-500 dark:text-slate-400"}`}>{lens.detail}</p>
                      </div>
                      <StageBadge stage={lens.stage} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
