"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2, MailX } from "lucide-react";

export function UnsubscribeCard() {
  const token = useSearchParams().get("t") ?? "";
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [error, setError] = useState("");

  const confirm = async () => {
    setState("loading");
    const response = await fetch("/api/email/unsubscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ t: token }) }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as { error?: string } | null;
    if (!response?.ok) {
      setError(body?.error ?? "Não foi possível descadastrar agora. Tente de novo.");
      setState("error");
      return;
    }
    setState("done");
  };

  return (
    <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-[#051647] text-[#C4D600]">
        {state === "done" ? <CheckCircle2 className="h-7 w-7" /> : <MailX className="h-7 w-7" />}
      </div>
      {state === "done" ? (
        <>
          <h1 className="text-xl font-semibold text-[#051647]">Pronto, você foi descadastrado</h1>
          <p className="mt-2 text-sm text-slate-600">Você não vai mais receber nossos e-mails de ofertas e novidades. Avisos importantes de pedidos e atendimento continuam normalmente.</p>
        </>
      ) : (
        <>
          <h1 className="text-xl font-semibold text-[#051647]">Não quer mais receber nossos e-mails?</h1>
          <p className="mt-2 text-sm text-slate-600">Confirme abaixo e paramos de enviar e-mails de ofertas e novidades das Óticas Brasil para você.</p>
          {!token && <p className="mt-4 text-sm font-medium text-[#9a3d12]">Link incompleto. Abra de novo pelo botão “Descadastrar” do e-mail.</p>}
          {state === "error" && <p role="alert" className="mt-4 text-sm font-medium text-[#9a3d12]">{error}</p>}
          <button
            type="button"
            disabled={!token || state === "loading"}
            onClick={confirm}
            className="mt-6 inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#051647] px-4 text-sm font-semibold text-white hover:bg-[#002187] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {state === "loading" && <Loader2 className="h-4 w-4 animate-spin" />}
            Confirmar descadastro
          </button>
        </>
      )}
    </section>
  );
}
