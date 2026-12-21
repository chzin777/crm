"use client";

import { useState } from "react";
import { Copy, Loader2, Unplug } from "lucide-react";
import { api, ghostButton, inputClass, labelClass, primaryButton } from "@/components/brasil-points/shared";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EntityDialog } from "@/components/EntityDialog";
import { FormSelect } from "@/components/FormSelect";
import { useToast } from "@/components/ToastProvider";
import { dateTime, errorText, type InstagramStatus } from "@/components/instagram/types";

const SCOPES = "instagram_basic, instagram_manage_comments, instagram_manage_messages, pages_show_list, pages_read_engagement, pages_manage_metadata, instagram_manage_insights";
type Option = { pageId: string; label: string };

export function ConnectionDialog({ status, onClose, onChange }: { status: InstagramStatus; onClose: () => void; onChange: () => void }) {
  const toast = useToast();
  const [token, setToken] = useState("");
  const [options, setOptions] = useState<Option[]>([]);
  const [pageId, setPageId] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const connect = async () => {
    setSaving(true);
    try {
      const result = await api<{ options?: Option[]; username?: string }>("/api/instagram", { method: "POST", body: JSON.stringify({ token, pageId: pageId || undefined }) });
      if (result.options) {
        setOptions(result.options);
        setPageId(result.options[0].pageId);
        return;
      }
      setToken("");
      setOptions([]);
      toast.success(`@${result.username} conectada`, "Buscando comentários e directs recentes.");
      onChange();
      await api("/api/instagram/sync", { method: "POST" });
      onChange();
    } catch (error) {
      toast.error("Instagram", errorText(error), { duration: 9000 });
      onChange();
    } finally {
      setSaving(false);
    }
  };
  const disconnect = async () => {
    try {
      await api("/api/instagram", { method: "DELETE" });
      toast.success("Conta desconectada");
      onChange();
      onClose();
    } catch (error) {
      toast.error("Não foi possível desconectar", errorText(error));
    }
  };

  if (confirming) return <ConfirmDialog title="Desconectar o Instagram?" description="O CRM para de receber directs e comentários. O histórico continua guardado." confirmLabel="Desconectar" variant="destructive" onConfirm={disconnect} onClose={() => setConfirming(false)} />;
  return (
    <EntityDialog titleId="instagram-connection" title="Conexão com o Instagram" description="Feita uma vez, por quem administra o app na Meta." onClose={onClose} size="center">
      <div className="space-y-5 text-sm text-slate-600 dark:text-slate-300">
        {status.account && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-white/10">
            <div>
              <p className="font-semibold text-slate-800 dark:text-white">@{status.account.username}</p>
              <p className="text-xs">Último aviso em tempo real: {status.account.lastWebhookAt ? dateTime(status.account.lastWebhookAt) : "nenhum ainda"}</p>
            </div>
            <button type="button" onClick={() => setConfirming(true)} className={ghostButton}><Unplug className="h-3.5 w-3.5" />Desconectar</button>
          </div>
        )}
        <section className="space-y-2">
          <h3 className="font-semibold text-slate-800 dark:text-white">1. Token de acesso</h3>
          <p>No Gerenciador de Negócios, em Usuários do sistema, dê acesso à página do Facebook ligada ao Instagram e gere um token permanente pelo mesmo app do WhatsApp, com estas permissões:</p>
          <p className="break-words rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs dark:bg-white/5">{SCOPES}</p>
          <label className="block space-y-1"><span className={labelClass}>Token</span><input type="password" autoComplete="off" value={token} onChange={(event) => { setToken(event.target.value); setOptions([]); setPageId(""); }} className={inputClass} /></label>
          {options.length > 0 && <FormSelect label="Qual conta conectar?" value={options.find((option) => option.pageId === pageId)?.label ?? ""} onChange={(label) => setPageId(options.find((option) => option.label === label)?.pageId ?? "")} options={options.map((option) => option.label)} />}
          <button type="button" disabled={!token.trim() || saving} onClick={() => void connect()} className={primaryButton}>{saving && <Loader2 className="h-4 w-4 animate-spin" />}{status.account ? "Trocar token" : "Conectar"}</button>
        </section>
        {status.webhook && (
          <section className="space-y-2">
            <h3 className="font-semibold text-slate-800 dark:text-white">2. Aviso em tempo real</h3>
            <p>No painel do app, em Webhooks, escolha o objeto Instagram, cole os dados abaixo e assine os campos <strong>comments</strong> e <strong>messages</strong>. Sem isso, o CRM só consulta a cada 5 minutos.</p>
            <CopyRow label="URL de retorno" value={status.webhook.url} />
            {status.webhook.verifyToken ? <CopyRow label="Token de verificação" value={status.webhook.verifyToken} /> : <p className="text-red-600 dark:text-red-400">META_APP_SECRET não está configurado no servidor.</p>}
          </section>
        )}
        <section className="space-y-2">
          <h3 className="font-semibold text-slate-800 dark:text-white">3. Liberação da Meta</h3>
          <p>O app precisa estar publicado e com acesso avançado nas permissões do Instagram. Antes disso, a Meta só entrega mensagens de quem tem função no app. No Instagram, deixe ligado o acesso de ferramentas conectadas às mensagens.</p>
        </section>
      </div>
    </EntityDialog>
  );
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const toast = useToast();
  return (
    <div className="space-y-1">
      <span className={labelClass}>{label}</span>
      <div className="flex gap-2">
        <input readOnly value={value} aria-label={label} className={inputClass} />
        <button type="button" aria-label={`Copiar ${label}`} onClick={() => void navigator.clipboard.writeText(value).then(() => toast.success("Copiado")).catch(() => toast.error("Não foi possível copiar"))} className={`${ghostButton} h-10`}><Copy className="h-4 w-4" /></button>
      </div>
    </div>
  );
}
