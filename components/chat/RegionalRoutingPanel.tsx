"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, BadgeCheck, Bot, ExternalLink, Hash, Loader2, MapPin, Megaphone, MessageCircle, Phone, Plus, Tag, UserRoundCheck, Users, Workflow } from "lucide-react";
import { LoadingSpinner } from "@/components/LoadingSpinner";

type Region = {
  flowId: string; flowName: string; status: string; nodeId: string | null;
  name: string; ufs: string[]; tag: string; cities: number; ddds: string[]; cepRanges: string[]; adIds: number;
  channelIds: string[]; campaignTags: string[]; fallbackQueue: string | null;
  signals: { recurring: boolean; ads: boolean; registration: boolean; ddd: boolean };
  botTriage: boolean; fallbackWhenOffline: boolean; handoffOverride: boolean;
  queue: { id: string; name: string | null; active: boolean; members: number; online: number };
};

const STATUS: Record<string, { label: string; className: string }> = {
  active: { label: "Ativa", className: "bg-emerald-100 text-emerald-800" },
  paused: { label: "Pausada", className: "bg-[#F7915E]/15 text-[#9a3d12]" },
  draft: { label: "Rascunho", className: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
};

const cep = (value: string) => (value.length === 8 ? `${value.slice(0, 5)}-${value.slice(5)}` : value);

function Chip({ on, icon: Icon, label }: { on: boolean; icon: typeof MapPin; label: string }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${on ? "bg-[#C4D600]/25 text-[#051647] dark:text-[#C4D600]" : "bg-slate-100 text-slate-400 line-through dark:bg-slate-800"}`}>
      <Icon className="h-3 w-3 shrink-0" />{label}
    </span>
  );
}

/**
 * /filas › Roteamento por região: resumo das regiões configuradas nas automações (passo "Rotear por região").
 * As regras são parâmetros do passo e se editam no fluxo, em /automacoes.
 */
export function RegionalRoutingPanel() {
  const [regions, setRegions] = useState<Region[] | null>(null);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const router = useRouter();
  const createRegion = async () => {
    setCreating(true);
    setCreateError("");
    const response = await fetch("/api/chat/regional-routing", { method: "POST" }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as { flowId?: string; error?: string } | null;
    if (!response?.ok || !body?.flowId) {
      setCreating(false);
      setCreateError(body?.error ?? "Não foi possível criar a região.");
      return;
    }
    router.push(`/automacoes/${body.flowId}`);
  };

  const load = useCallback(async () => {
    const response = await fetch("/api/chat/regional-routing", { cache: "no-store" }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as { data?: Region[]; error?: string } | null;
    if (!response?.ok || !body?.data) {
      setError(body?.error ?? "Não foi possível carregar o roteamento.");
      return;
    }
    setRegions(body.data);
    setError("");
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial (setState só depois do fetch)
    void load();
  }, [load]);

  if (error) return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</p>;
  if (!regions) return <div className="flex h-48 items-center justify-center"><LoadingSpinner label="Carregando roteamento..." /></div>;

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#07194f]">
        <p className="min-w-0 flex-1 break-words text-xs text-slate-500 dark:text-slate-400">
          O roteamento por região é uma automação: gatilho <strong className="text-slate-700 dark:text-slate-200">Nova conversa no WhatsApp</strong> e passo <strong className="text-slate-700 dark:text-slate-200">Rotear por região</strong>, com UFs, cidades, DDDs, faixas de CEP, canais do WhatsApp, campanhas, anúncios, fila, fila de fallback, etiqueta e triagem como parâmetros. O cliente vai sempre para a fila; quem atende é quem está vinculado a ela.
        </p>
        <div className="flex shrink-0 flex-wrap gap-2">
          <button type="button" disabled={creating} onClick={() => void createRegion()} className="inline-flex h-9 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 px-3 text-xs font-semibold text-[#002187] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:text-[#C4D600] dark:hover:bg-slate-800">
            {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Nova região
          </button>
          <Link href="/automacoes" className="inline-flex h-9 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg bg-[#051647] px-3 text-xs font-semibold text-white hover:bg-[#002187] dark:bg-[#C4D600] dark:text-[#051647]">
            <Workflow className="h-4 w-4" />Automações
          </Link>
        </div>
        {createError && <p role="alert" className="w-full break-words text-xs font-medium text-[#9a3d12] dark:text-[#F7915E]">{createError}</p>}
      </div>

      {regions.length === 0 ? (
        <p className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">Nenhuma automação com o passo Rotear por região.</p>
      ) : (
        <div className="grid min-w-0 gap-4 lg:grid-cols-2">
          {regions.map((region) => {
            const status = STATUS[region.status] ?? STATUS.draft;
            const ready = region.queue.active && region.queue.members > 0;
            return (
              <section key={`${region.flowId}-${region.nodeId}`} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-[#07194f]">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                      <MapPin className="h-4 w-4 shrink-0 text-[#002187] dark:text-[#C4D600]" />
                      <span className="break-words">{region.name || "(sem nome)"}{region.ufs.length ? ` (${region.ufs.join(", ")})` : ""}</span>
                      <span className="font-normal text-slate-400">→</span>
                      <span className="break-words">{region.queue.name ?? "(fila não encontrada)"}</span>
                    </h2>
                    <p className="mt-0.5 break-words text-[11px] text-slate-500 dark:text-slate-400">{region.flowName} · etiqueta {region.tag || "-"}</p>
                  </div>
                  <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${status.className}`}>{status.label}</span>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300"><Users className="h-3 w-3" />{region.queue.members} vinculado{region.queue.members === 1 ? "" : "s"}</span>
                  <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${region.queue.online ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"}`}><BadgeCheck className="h-3 w-3" />{region.queue.online} online</span>
                </div>

                {!ready && (
                  <p role="status" className="mt-3 flex items-start gap-2 rounded-lg bg-[#F7915E]/10 p-2.5 text-xs text-[#9a3d12] dark:text-[#F7915E]">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="min-w-0 break-words">A fila ainda não tem atendentes vinculados (aba Equipe ou cartão da fila). Até lá, as conversas da região seguem na fila {region.fallbackQueue ?? "normal"} com a etiqueta: nada fica parado.</span>
                  </p>
                )}

                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Chip on={region.signals.recurring} icon={UserRoundCheck} label="Recorrente" />
                  <Chip on={region.signals.ads} icon={Megaphone} label={`Anúncio${region.adIds ? ` (${region.adIds} ids)` : ""}`} />
                  <Chip on={region.signals.registration} icon={MapPin} label={`Cadastro (${region.cities} cidades)`} />
                  <Chip on={region.signals.ddd} icon={Phone} label={`DDD ${region.ddds.join(", ") || "-"}`} />
                  {region.channelIds.length > 0 && <Chip on icon={MessageCircle} label={`${region.channelIds.length} canal${region.channelIds.length === 1 ? "" : "is"} do WhatsApp`} />}
                  {region.campaignTags.length > 0 && <Chip on icon={Tag} label={`Campanhas: ${region.campaignTags.join(", ")}`} />}
                  <Chip on={region.botTriage} icon={Bot} label="Triagem pela IA" />
                </div>

                <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1 text-[11px] text-slate-500 min-[400px]:grid-cols-2 dark:text-slate-400">
                  <div className="flex min-w-0 items-center gap-1"><Hash className="h-3 w-3 shrink-0" /><dt className="whitespace-nowrap">CEP:</dt><dd className="min-w-0 break-words">{region.cepRanges.length ? region.cepRanges.map((range) => range.split("-").map(cep).join(" a ")).join("; ") : "-"}</dd></div>
                  <div className="min-w-0 break-words">Sem ninguém online: {region.fallbackWhenOffline ? `fila ${region.fallbackQueue ?? "normal"}` : "espera na fila da região"}</div>
                  <div className="min-w-0 break-words min-[400px]:col-span-2">Fila de fallback: {region.fallbackQueue ?? "fila atual (normal)"}</div>
                  <div className="min-w-0 break-words min-[400px]:col-span-2">Transbordo da IA/menu: {region.handoffOverride ? "vai para a fila da região" : "mantém a fila escolhida"}</div>
                </dl>

                <div className="mt-4 flex justify-end">
                  <Link href={`/automacoes/${region.flowId}`} className="inline-flex h-9 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 px-3 text-xs font-semibold text-[#002187] hover:bg-slate-50 dark:border-slate-700 dark:text-[#C4D600] dark:hover:bg-slate-800">
                    <ExternalLink className="h-3.5 w-3.5" />Editar regras
                  </Link>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
