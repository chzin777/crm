"use client";
import { useEffect, useState } from "react";
import { Check, ShieldAlert } from "lucide-react";
import { useToast } from "@/components/ToastProvider";

type Denial = { orderKey: string | null; at: string; cpfChecked: boolean };

/** Cliente disse que não comprou: pesquisas pausadas até a equipe conferir o cadastro. */
export function PurchaseDenialCard({ conversationId, canWrite, tick }: { conversationId: string; canWrite: boolean; tick: number }) {
  const toast = useToast();
  const [denial, setDenial] = useState<Denial | null>(null);
  const [saving, setSaving] = useState(false);
  const url = `/api/chat/conversations/${conversationId}/purchase-denial`;

  useEffect(() => {
    let active = true;
    fetch(url, { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as { denial: Denial | null }).denial : null))
      .then((data) => { if (active) setDenial(data); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [url, tick]);

  if (!denial) return null;

  const resolve = async () => {
    setSaving(true);
    const response = await fetch(url, { method: "PATCH" }).catch(() => null);
    setSaving(false);
    if (!response?.ok) { toast.error("Não foi possível liberar", "Tente de novo."); return; }
    setDenial(null);
    toast.success("Cadastro conferido", "As pesquisas voltam a ser enviadas para este número.");
  };

  return (
    <section className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
      <div className="rounded-lg bg-amber-50 px-2.5 py-2 text-xs text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
        <p className="flex items-start gap-1.5 font-semibold"><ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />Cliente não reconhece a compra{denial.orderKey ? ` (pedido ${denial.orderKey})` : ""}</p>
        <p className="mt-1 break-words">Pesquisas pausadas para este número. {denial.cpfChecked ? "O resultado da conferência por CPF está na conversa." : "Peça o CPF: a busca no VMSet é automática."}</p>
        {canWrite && (
          <button type="button" disabled={saving} onClick={() => void resolve()} className="mt-2 inline-flex cursor-pointer items-center gap-1 rounded-md bg-[#C4D600] px-2 py-1 text-[11px] font-semibold text-[#051647] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60">
            <Check className="h-3 w-3" />Cadastro conferido
          </button>
        )}
      </div>
    </section>
  );
}
