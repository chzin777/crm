"use client";

import { useEffect, useState } from "react";
import { Link2, Loader2, MapPin, Search, UserCheck } from "lucide-react";
import { useToast } from "@/components/ToastProvider";

type Match = { id: string; name: string; phone: string | null; city: string | null; hasCpf: boolean; instagram: string | null };

/**
 * Direct de alguém que já é cliente: a equipe acha o cadastro (nome, telefone ou CPF) e liga a conversa a ele.
 * O cliente ganha o @ e os próximos directs da pessoa já chegam no cadastro certo.
 */
export function InstagramLinkCard({ conversationId, handle, onLinked }: { conversationId: string; handle: string | null; onLinked: (name: string) => void }) {
  const toast = useToast();
  const [term, setTerm] = useState("");
  const [state, setState] = useState<{ term: string; items: Match[] }>({ term: "", items: [] });
  const [linking, setLinking] = useState("");
  const query = term.trim();

  useEffect(() => {
    if (query.length < 3) return;
    let active = true;
    const timer = window.setTimeout(() => {
      fetch(`/api/chat/conversations/${conversationId}/link?q=${encodeURIComponent(query)}`, { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : { items: [] }))
        .then((data: { items: Match[] }) => { if (active) setState({ term: query, items: data.items }); })
        .catch(() => { if (active) setState({ term: query, items: [] }); });
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [conversationId, query]);

  const link = async (match: Match) => {
    if (linking) return;
    setLinking(match.id);
    const response = await fetch(`/api/chat/conversations/${conversationId}/link`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contactId: match.id }) }).catch(() => null);
    const data = (await response?.json().catch(() => null)) as { error?: string; name?: string } | null;
    setLinking("");
    if (!response?.ok) { toast.error(data?.error ?? "Não foi possível ligar ao cliente. Tente de novo."); return; }
    toast.success(`Instagram ligado a ${data?.name ?? match.name}.`);
    setTerm("");
    onLinked(data?.name ?? match.name);
  };

  const loading = query.length >= 3 && state.term !== query;
  const items = query.length >= 3 ? state.items : [];
  return (
    <div className="rounded-xl border border-dashed border-[#002187]/30 bg-[#002187]/[0.03] p-3 dark:border-[#C4D600]/30 dark:bg-white/[0.03]">
      <p className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><Link2 className="h-4 w-4 text-[#002187] dark:text-[#C4D600]" />Já é cliente? Ligue ao cadastro do CRM</p>
      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">O cliente ganha o {handle ? <strong>@{handle}</strong> : "Instagram"} e fica com telefone, CPF, e-mail e Instagram juntos. Os próximos directs já chegam no cadastro dele.</p>
      <label className="relative mt-2.5 block">
        <span className="sr-only">Buscar cliente por nome, telefone ou CPF</span>
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <input value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Nome, telefone ou CPF do cliente" autoComplete="off" maxLength={80} className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-8 text-sm text-slate-900 outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]" />
        {loading && <Loader2 className="absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-slate-400" aria-hidden />}
      </label>
      {query.length >= 3 && !loading && items.length === 0 && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Nenhum cliente encontrado.</p>}
      {items.length > 0 && (
        <ul className="mt-2 divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 bg-white dark:divide-white/5 dark:border-slate-700 dark:bg-slate-900">
          {items.map((item) => (
            <li key={item.id} className="flex min-w-0 items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-900 dark:text-white">{item.name}</p>
                <p className="flex min-w-0 flex-wrap gap-x-2 text-[11px] text-slate-500 dark:text-slate-400">
                  {item.phone && <span>Telefone {item.phone}</span>}
                  {item.city && <span className="inline-flex items-center gap-0.5"><MapPin className="h-3 w-3" aria-hidden />{item.city}</span>}
                  {item.hasCpf && <span>Com CPF</span>}
                  {item.instagram && <span>@{item.instagram}</span>}
                </p>
              </div>
              <button type="button" onClick={() => void link(item)} disabled={!!linking} className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-[#051647] px-3 text-xs font-semibold text-white hover:bg-[#002187] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#C4D600] dark:text-[#051647]">
                {linking === item.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserCheck className="h-3.5 w-3.5" />}Ligar
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
