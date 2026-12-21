"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, BellOff, CheckCircle2, Info, Loader2, Star } from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";

/** Espelho do CloseNpsContext do servidor (lib/chat/nps.ts é server-only). */
type CloseNpsContext = {
  canSend: boolean;
  blockedReason: "disabled" | "window" | "channel" | null;
  cooldownDays: number;
  lastSurveyAt: string | null;
  lastAnsweredAt: string | null;
  lastScore: number | null;
  lastClosedAt: string | null;
  recommendSkip: boolean;
};

const DAY_MS = 24 * 60 * 60_000;

/** "hoje", "ontem", "há 3 dias" (dias de calendário). */
function daysAgo(iso: string) {
  const start = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(new Date(iso))) / DAY_MS);
  if (days <= 0) return "hoje";
  if (days === 1) return "ontem";
  return `há ${days} dias`;
}

function recentNotice(context: CloseNpsContext) {
  if (context.lastAnsweredAt) return `Cliente já avaliou o atendimento ${daysAgo(context.lastAnsweredAt)}${context.lastScore !== null ? ` (nota ${context.lastScore})` : ""} — recomendado encerrar sem NPS.`;
  if (context.lastSurveyAt) return `Cliente já recebeu a pesquisa NPS ${daysAgo(context.lastSurveyAt)} — recomendado encerrar sem NPS.`;
  if (context.lastClosedAt) return `Cliente teve outro atendimento encerrado ${daysAgo(context.lastClosedAt)} — recomendado encerrar sem NPS.`;
  return null;
}

const BLOCKED_TEXT: Record<NonNullable<CloseNpsContext["blockedReason"]>, string> = {
  disabled: "A pesquisa de satisfação está desligada nas configurações do atendimento.",
  channel: "A pesquisa de satisfação é enviada só pelo WhatsApp.",
  window: "O cliente não escreve há mais de 24h: a pesquisa não pode ser enviada.",
};

interface CloseConversationDialogProps {
  conversationId: string;
  name: string;
  onClose: () => void;
  /** Encerramento confirmado; enquanto a promessa roda, o modal mostra o carregamento e não fecha. */
  onConfirm: (sendNps: boolean) => Promise<void>;
}

/** Finalizar atendimento escolhendo enviar ou não a pesquisa NPS; NPS recente pré-seleciona "sem NPS". */
export function CloseConversationDialog({ conversationId, name, onClose, onConfirm }: CloseConversationDialogProps) {
  const [context, setContext] = useState<CloseNpsContext | null>(null);
  const [failed, setFailed] = useState(false);
  const [sendNps, setSendNps] = useState(true);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch(`/api/chat/conversations/${conversationId}/close`)
      .then(async (response) => {
        const data = response.ok ? ((await response.json()) as { data: CloseNpsContext }).data : null;
        if (!active) return;
        if (!data) {
          setFailed(true);
          return;
        }
        setContext(data);
        setSendNps(data.canSend && !data.recommendSkip);
      })
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [conversationId]);

  const loading = !context && !failed;
  const canSend = failed || !!context?.canSend;
  const notice = context?.recommendSkip ? recentNotice(context) : null;

  const confirm = async () => {
    setRunning(true);
    try {
      await onConfirm(canSend && sendNps);
    } finally {
      setRunning(false);
    }
  };

  const option = (value: boolean, title: string, hint: string, icon: React.ReactNode, disabled = false) => {
    const selected = !disabled && sendNps === value;
    return (
      <label
        className={`flex min-w-0 items-start gap-3 rounded-xl border p-3 transition-colors ${disabled ? "cursor-not-allowed border-slate-200 bg-slate-50 opacity-60 dark:border-slate-700 dark:bg-white/5" : selected ? "cursor-pointer border-[#002187] bg-[#002187]/5 ring-1 ring-[#002187] dark:border-[#C4D600] dark:bg-[#C4D600]/10 dark:ring-[#C4D600]" : "cursor-pointer border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-white/5"}`}
      >
        <input type="radio" name="close-nps" className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#002187]" checked={selected} disabled={disabled || running} onChange={() => setSendNps(value)} />
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${selected ? "bg-[#002187] text-white dark:bg-[#C4D600] dark:text-[#051647]" : "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-300"}`}>{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-semibold text-slate-900 dark:text-white">{title}</span>
          <span className="mt-0.5 block break-words text-xs text-slate-500 dark:text-slate-400">{hint}</span>
        </span>
      </label>
    );
  };

  return (
    <EntityDialog
      titleId="close-conversation-dialog"
      title="Finalizar atendimento"
      description={`Encerrar a conversa com ${name}.`}
      onClose={running ? () => undefined : onClose}
      size="sheet"
      header={
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300"><CheckCircle2 className="h-4 w-4" /></span>
          <div className="min-w-0">
            <p className="text-base font-bold text-slate-900 dark:text-white">Finalizar atendimento</p>
            <p className="mt-1 break-words text-xs text-slate-500 dark:text-slate-400">Encerrar a conversa com <span className="font-semibold text-slate-700 dark:text-slate-200">{name}</span>. Escolha se o cliente recebe a pesquisa de satisfação.</p>
          </div>
        </div>
      }
    >
      <div className="flex min-w-0 flex-col gap-2.5">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500 dark:text-slate-400"><Loader2 className="h-4 w-4 animate-spin" />Verificando pesquisas recentes...</div>
        ) : (
          <>
            {notice && (
              <p role="status" className="flex min-w-0 items-start gap-2 rounded-xl border border-[#F7915E]/40 bg-[#F7915E]/10 p-3 text-xs font-medium text-[#9a4a1f] dark:text-[#F7915E]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0 break-words">{notice}</span>
              </p>
            )}
            {failed && (
              <p className="flex min-w-0 items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-700 dark:bg-white/5 dark:text-slate-300">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0 break-words">Não foi possível verificar as pesquisas recentes deste cliente. Escolha abaixo.</span>
              </p>
            )}
            {option(true, "Encerrar e enviar pesquisa NPS", context?.blockedReason ? BLOCKED_TEXT[context.blockedReason] : "Despedida + pergunta de 0 a 10 sobre o atendimento.", <Star className="h-4 w-4" />, !canSend)}
            {option(false, "Encerrar sem enviar NPS", "Só a despedida. Nenhuma pesquisa é enviada nem fica aguardando nota.", <BellOff className="h-4 w-4" />)}
            {context && context.cooldownDays > 0 && !notice && canSend && (
              <p className="break-words text-[11px] text-slate-400">Nenhuma pesquisa ou atendimento encerrado com este cliente nos últimos {context.cooldownDays} dias.</p>
            )}
          </>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" disabled={running} onClick={onClose} className="inline-flex h-9 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/5">
            Cancelar
          </button>
          <button
            type="button"
            autoFocus
            disabled={running || loading}
            onClick={() => void confirm()}
            className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#002187] px-4 text-xs font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {running && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {canSend && sendNps ? "Finalizar e enviar NPS" : "Finalizar sem NPS"}
          </button>
        </div>
      </div>
    </EntityDialog>
  );
}
