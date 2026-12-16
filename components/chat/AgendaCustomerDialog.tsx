"use client";
import { useEffect, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { fieldClass } from "@/components/chat/MenuFormParts";
import { usePhoneDisplay } from "@/hooks/usePhoneDisplay";
import type { ConversationItem } from "@/lib/chat/types";

const SEARCH_DEBOUNCE_MS = 300;
const RESULT_LIMIT = 20;

type Result = { term: string; items: ConversationItem[]; failed: boolean };

/** Primeiro passo do novo retorno: o lembrete fica preso a uma conversa, então a busca é nas conversas do atendimento. */
export function AgendaCustomerDialog({ onClose, onPick }: { onClose: () => void; onPick: (customer: { conversationId: string; name: string }) => void }) {
  const phoneDisplay = usePhoneDisplay();
  const [search, setSearch] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const term = search.trim();
  const loading = result?.term !== term;

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams({ tab: "all", limit: String(RESULT_LIMIT) });
      if (term) query.set("search", term);
      fetch(`/api/chat/conversations?${query}`, { cache: "no-store", signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const data = (await response.json()) as { items: ConversationItem[] };
          setResult({ term, items: data.items, failed: false });
        })
        .catch(() => {
          if (!controller.signal.aborted) setResult({ term, items: [], failed: true });
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [term]);

  return (
    <EntityDialog titleId="agenda-customer-title" title="Novo retorno" description="Escolha o cliente para agendar o retorno." onClose={onClose} size="sm" fixedHeight>
      <div className="relative shrink-0 p-1">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input autoFocus value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nome ou telefone do cliente" aria-label="Buscar cliente" className={`${fieldClass} h-10 pl-9`} />
      </div>
      <div className="mt-2 min-h-0 flex-1 overflow-y-auto p-1">
        {loading ? (
          <div className="flex justify-center py-10"><LoadingSpinner label="Buscando clientes..." size={24} /></div>
        ) : result.failed ? (
          <p role="alert" className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">Não foi possível buscar. Tente de novo.</p>
        ) : result.items.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">Nenhuma conversa encontrada. Para um cliente sem conversa, inicie uma em Atendimento primeiro.</p>
        ) : (
          <ul className="space-y-1">
            {result.items.map((item) => {
              const name = phoneDisplay.name(item.name);
              return (
                <li key={item.id}>
                  <button type="button" onClick={() => onPick({ conversationId: item.id, name })} className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-slate-100 dark:hover:bg-white/5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{name}</span>
                      <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{phoneDisplay.show(item.phone)}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </EntityDialog>
  );
}
