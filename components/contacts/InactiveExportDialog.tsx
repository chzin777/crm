"use client";

import { useEffect, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import { FormMultiSelect } from "@/components/FormMultiSelect";
import { FormSelect } from "@/components/FormSelect";
import { pagePrimaryButton } from "@/components/PageHeader";
import { useToast } from "@/components/ToastProvider";
import { INACTIVE_MONTHS } from "@/lib/inactive-customers";

type StoreOption = { code: string; name: string };
const monthLabel = (months: number) => `Mais de ${months} meses`;

/** Exporta os clientes sem compra há mais de N meses, com uma aba por loja (só administrador). */
export function InactiveExportDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [options, setOptions] = useState<StoreOption[] | null>(null);
  const [stores, setStores] = useState<string[]>([]);
  const [months, setMonths] = useState<number>(12);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/contacts/inactive", { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as { data?: StoreOption[]; error?: string };
        if (!response.ok || !body.data) throw new Error(body.error ?? "Não foi possível carregar as lojas.");
        if (active) setOptions(body.data);
      })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Não foi possível carregar as lojas."); });
    return () => { active = false; };
  }, []);

  const names = new Map(options?.map((item) => [item.code, item.name]));

  const download = async () => {
    setExporting(true);
    setError("");
    try {
      const response = await fetch("/api/contacts/inactive", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stores, months }) });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "Não foi possível gerar a planilha. Tente de novo.");
      }
      const total = Number(response.headers.get("X-Total-Clientes") ?? 0);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `clientes-sem-compra-${months}-meses.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast.success("Planilha exportada", `${total.toLocaleString("pt-BR")} ${total === 1 ? "cliente" : "clientes"}, uma aba por loja.`);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível gerar a planilha. Tente de novo.");
      setExporting(false);
    }
  };

  return (
    <EntityDialog titleId="exportar-sem-compra" title="Exportar clientes sem compra" description="Cada cliente aparece na loja da última compra. Quem comprou há pouco em qualquer loja da rede não entra." onClose={onClose}>
      <div className="space-y-4">
        {options ? (
          <FormMultiSelect label="Lojas" selected={stores} options={options.map((item) => item.code)} optionLabel={(code) => `${code} · ${names.get(code) ?? ""}`} onChange={setStores} placeholder="Escolha as lojas" searchable required />
        ) : !error && (
          <p className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400"><Loader2 className="h-4 w-4 animate-spin" />Carregando as lojas...</p>
        )}
        <FormSelect label="Sem compra há" value={monthLabel(months)} options={INACTIVE_MONTHS.map(monthLabel)} onChange={(value) => setMonths(INACTIVE_MONTHS.find((item) => monthLabel(item) === value) ?? 12)} />
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <div className="flex justify-end">
          <button type="button" onClick={() => void download()} disabled={!stores.length || exporting} className={`${pagePrimaryButton} disabled:cursor-not-allowed disabled:opacity-50`}>
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {exporting ? "Gerando..." : "Exportar planilha"}
          </button>
        </div>
      </div>
    </EntityDialog>
  );
}
