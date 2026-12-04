"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Link2, MousePointerClick, Search, Send, UserRound } from "lucide-react";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useToast } from "@/components/ToastProvider";
import { WhatsAppIcon } from "@/components/WhatsAppIcon";
import { EmptyState, cardClass } from "@/components/dashboard/DashboardKit";
import { CustomSelect } from "@/components/CustomSelect";
import { api, ghostButton, inputClass, labelClass, primaryButton } from "@/components/brasil-points/shared";
import { usePhoneDisplay } from "@/hooks/usePhoneDisplay";
import { fmtDateTime, type Campaign } from "@/components/referrals/types";

type ContactHit = { id: string; name: string; phone: string | null; cpf: string | null; store: string | null; purchases: number; marketingOptOut: boolean };
type Generated = { id: string; code: string; link: string; message: string; windowOpen: boolean; campaignName: string; contact: { id: string; name: string; phone: string | null } };
type CodeRow = { id: string; code: string; link: string; campaignName: string; clicks: number; referrals: number; lastClickAt: string | null; createdAt: string; createdBy: string | null; referrer: { name: string; phone: string | null } | null };

/** wa.me do cliente indicador com o texto pronto (abre o WhatsApp de quem está usando o CRM). */
const waLink = (phone: string | null, text: string) => {
  let digits = (phone ?? "").replace(/\D/g, "");
  if (digits && !digits.startsWith("55")) digits = `55${digits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
};

/** Gerador de link por cliente: busca, gera/copia o link curto e envia pelo WhatsApp. */
export function LinkGeneratorTab({ campaigns }: { campaigns: Campaign[] }) {
  const toast = useToast();
  const phoneDisplay = usePhoneDisplay();
  const live = campaigns.filter((item) => item.isActive);
  const [campaignId, setCampaignId] = useState("");
  const [search, setSearch] = useState("");
  const [hits, setHits] = useState<ContactHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [recent, setRecent] = useState<CodeRow[] | null>(null);

  useEffect(() => {
    if (!campaignId && live[0]) setCampaignId(live[0].id);
  }, [campaignId, live]);

  const loadRecent = useCallback(() => api<CodeRow[]>("/api/indicacoes/codes").then(setRecent).catch(() => setRecent([])), []);
  useEffect(() => {
    void loadRecent();
  }, [loadRecent]);

  useEffect(() => {
    const term = search.trim();
    if (term.length < 2) { setHits(null); return; }
    let active = true;
    setSearching(true);
    const timer = setTimeout(() => {
      api<ContactHit[]>(`/api/indicacoes/contacts?q=${encodeURIComponent(term)}`)
        .then((data) => { if (active) setHits(data); })
        .catch(() => { if (active) setHits([]); })
        .finally(() => { if (active) setSearching(false); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [search]);

  const generate = async (contact: ContactHit) => {
    if (!campaignId) { toast.error("Escolha a campanha", "Crie ou ative uma campanha na aba Regras & Campanhas."); return; }
    setBusy(true);
    try {
      const data = await api<Generated>("/api/indicacoes/codes", { method: "POST", body: JSON.stringify({ campaignId, contactId: contact.id }) });
      setGenerated(data);
      setMessage(data.message);
      void loadRecent();
    } catch (error) {
      toast.error("Link não gerado", (error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      toast.error("Não foi possível copiar");
    }
  };

  const sendInChat = async () => {
    if (!generated) return;
    setBusy(true);
    try {
      await fetch(`/api/indicacoes/codes/${generated.id}/send`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message }) }).then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Não foi possível enviar.");
      });
      toast.success("Link enviado na conversa do cliente");
    } catch (error) {
      toast.error("Não enviado", (error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className={`${cardClass} min-w-0 space-y-3 p-4`}>
        <h2 className="flex items-center gap-2 text-sm font-bold text-[#051647] dark:text-white"><Link2 className="h-4 w-4 text-[#F7915E]" />Gerar link de indicação</h2>
        {live.length === 0 ? <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">Nenhuma campanha ativa. Crie ou ative uma em Regras & Campanhas.</p> : (
          <div className="space-y-1"><span className={labelClass}>Campanha</span><CustomSelect value={campaignId} onChange={setCampaignId} options={live.map((item) => ({ value: item.id, label: item.name }))} /></div>
        )}
        <label className="block space-y-1">
          <span className={labelClass}>Cliente que vai indicar</span>
          <span className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nome, telefone ou CPF" className={`${inputClass} pl-9`} />
          </span>
        </label>
        {searching && <div className="flex justify-center py-4"><LoadingSpinner label="Buscando..." size={22} /></div>}
        {!searching && hits && (
          <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-100 dark:divide-white/5 dark:border-white/10">
            {hits.length === 0 && <li className="px-3 py-4 text-center text-xs text-slate-400">Nenhum cliente encontrado.</li>}
            {hits.map((contact) => (
              <li key={contact.id} className="flex min-w-0 items-center gap-2 px-3 py-2">
                <UserRound className="h-4 w-4 shrink-0 text-slate-400" />
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold text-slate-800 dark:text-slate-100">{contact.name}</p>
                  <p className="break-words text-[11px] text-slate-500 dark:text-slate-400">{contact.phone ? phoneDisplay.show(contact.phone) : "sem telefone"}{contact.store ? ` · loja ${contact.store}` : ""} · {contact.purchases} compra(s){contact.marketingOptOut ? " · opt-out" : ""}</p>
                </div>
                <button type="button" disabled={busy || !campaignId} onClick={() => void generate(contact)} className={ghostButton}>Gerar</button>
              </li>
            ))}
          </ul>
        )}

        {generated && (
          <div className="space-y-3 rounded-2xl border border-[#C4D600] bg-[#C4D600]/10 p-3">
            <div className="min-w-0">
              <p className="break-words text-xs font-semibold text-[#051647] dark:text-white">{generated.contact.name} · {generated.campaignName}</p>
              <div className="mt-1 flex min-w-0 items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg bg-white px-2 py-1.5 text-xs text-[#002187] dark:bg-white/10 dark:text-[#C4D600]">{generated.link}</code>
                <button type="button" onClick={() => void copy(generated.link, "link")} className={ghostButton} aria-label="Copiar link">{copied === "link" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}</button>
              </div>
            </div>
            <label className="block space-y-1"><span className={labelClass}>Mensagem para o cliente</span><textarea value={message} onChange={(event) => setMessage(event.target.value)} rows={4} className={`${inputClass} h-auto py-2`} /></label>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void copy(message, "msg")} className={ghostButton}>{copied === "msg" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}Copiar mensagem</button>
              {generated.contact.phone && <a href={waLink(generated.contact.phone, message)} target="_blank" rel="noreferrer" className={ghostButton}><WhatsAppIcon className="h-3.5 w-3.5" />Abrir no WhatsApp</a>}
              <button type="button" disabled={busy || !generated.windowOpen} onClick={() => void sendInChat()} className={primaryButton} title={generated.windowOpen ? "Envia na conversa aberta do cliente no /chat" : "Sem conversa aberta na janela de 24 h: use Abrir no WhatsApp"}><Send className="h-4 w-4" />Enviar pelo CRM</button>
            </div>
            {!generated.windowOpen && <p className="text-[11px] text-slate-500 dark:text-slate-400">Sem conversa aberta nas últimas 24 h: envie pelo botão do WhatsApp ou copie a mensagem.</p>}
          </div>
        )}
      </section>

      <section className={`${cardClass} min-w-0 overflow-hidden`}>
        <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-bold text-[#051647] dark:border-white/10 dark:text-white">Links gerados recentemente</h2>
        {!recent ? <div className="flex justify-center py-10"><LoadingSpinner label="Carregando..." size={26} /></div> : recent.length === 0 ? (
          <div className="p-6"><EmptyState icon={Link2} title="Nenhum link ainda" text="Busque um cliente ao lado para gerar o primeiro link." /></div>
        ) : (
          <ul className="max-h-[32rem] divide-y divide-slate-100 overflow-y-auto dark:divide-white/5">
            {recent.map((row) => (
              <li key={row.id} className="flex min-w-0 items-center gap-2 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold text-slate-800 dark:text-slate-100">{row.referrer?.name ?? "—"}</p>
                  <p className="break-words text-[11px] text-slate-500 dark:text-slate-400">{row.campaignName} · <span className="font-mono">{row.code}</span> · gerado {fmtDateTime(row.createdAt)}{row.createdBy ? ` por ${row.createdBy}` : ""}</p>
                  <p className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400"><MousePointerClick className="h-3 w-3" />{row.clicks} clique(s) · {row.referrals} indicação(ões)</p>
                </div>
                <button type="button" onClick={() => void copy(row.link, row.id)} className={ghostButton} aria-label="Copiar link">{copied === row.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
