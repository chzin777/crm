"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Gift } from "lucide-react";
import { STATUS_LABELS, type ReferralStatus } from "@/lib/referrals/shared";
import { usePhoneDisplay } from "@/hooks/usePhoneDisplay";

type Info = {
  id: string; status: string; statusReason: string | null; campaignName: string;
  referrer: { id: string; name: string; phone: string | null } | null;
  referredPrize: string; referredEligibleItems: string; referrerPrize: string; minPurchaseAmount: number;
  expiresAt: string | null; referredRewardCode: string | null; referredRedeemedAt: string | null;
};

const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");

/** Selo "Indicação Premiada" no cabeçalho do /chat: quem indicou e o prêmio a que o indicado tem direito. */
export function ReferralBadge({ contactId }: { contactId: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  const phoneDisplay = usePhoneDisplay();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let active = true;
    setInfo(null);
    setOpen(false);
    fetch(`/api/indicacoes/conversation/${encodeURIComponent(contactId)}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { data?: Info | null } | null) => { if (active) setInfo(body?.data ?? null); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [contactId]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!buttonRef.current?.contains(event.target as Node) && !(event.target as HTMLElement).closest?.("[data-referral-pop]")) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  if (!info) return null;
  const blocked = info.status === "CANCELADO" || info.status === "EXPIRADO";

  const toggle = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) setPosition({ top: rect.bottom + 6, left: Math.max(8, Math.min(rect.left, window.innerWidth - 328)) });
    setOpen((value) => !value);
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        title={info.referrer ? `Indicação Premiada: indicado por ${info.referrer.name}` : "Indicação Premiada"}
        className={`inline-flex min-w-0 max-w-[11rem] shrink cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${blocked ? "border-slate-300 bg-slate-100 text-slate-500 dark:border-white/15 dark:bg-white/10 dark:text-slate-300" : "border-[#F7915E] bg-[#F7915E]/15 text-[#051647] dark:text-[#F7915E]"}`}
      >
        <Gift className="h-3 w-3 shrink-0" />
        <span className="truncate">Indicação{info.referrer ? ` · ${info.referrer.name.split(/\s+/)[0]}` : ""}</span>
      </button>
      {open && position && createPortal(
        <div data-referral-pop style={{ top: position.top, left: position.left }} className="fixed z-[120] w-[min(320px,calc(100vw-16px))] min-w-0 space-y-2 rounded-2xl border border-slate-200 bg-white p-3 text-xs shadow-2xl dark:border-white/10 dark:bg-[#07194f]">
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[#F7915E]"><Gift className="h-3.5 w-3.5" />Indicação Premiada</p>
          <p className="break-words text-slate-700 dark:text-slate-200">Indicado por <b>{info.referrer?.name ?? "cliente"}</b>{info.referrer?.phone ? ` (${phoneDisplay.show(info.referrer.phone)})` : ""}</p>
          <p className="break-words text-slate-500 dark:text-slate-400">{info.campaignName} · {STATUS_LABELS[info.status as ReferralStatus] ?? info.status}</p>
          {info.statusReason && <p className="break-words rounded-lg bg-amber-50 px-2 py-1 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">{info.statusReason}</p>}
          <div className="rounded-xl bg-[#C4D600]/15 p-2">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Prêmio do indicado</p>
            <p className="break-words font-semibold text-[#051647] dark:text-white">{info.referredPrize}</p>
            {info.referredEligibleItems && <p className="break-words text-[11px] text-slate-500 dark:text-slate-400">{info.referredEligibleItems}</p>}
            {info.minPurchaseAmount > 0 && <p className="text-[11px] text-slate-500 dark:text-slate-400">Compra mínima: {brl(info.minPurchaseAmount)}</p>}
            {info.referredRewardCode && <p className="mt-1 text-[11px]">Código: <b className="font-mono">{info.referredRewardCode}</b>{info.referredRedeemedAt ? " (já resgatado)" : ""}</p>}
          </div>
          <p className="break-words text-[11px] text-slate-500 dark:text-slate-400">Quem indicou ganha: {info.referrerPrize}. Válida até {date(info.expiresAt)}.</p>
        </div>,
        document.body,
      )}
    </>
  );
}
