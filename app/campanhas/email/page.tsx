"use client";

import { PageHeader, pagePrimaryButton } from "@/components/PageHeader";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Copy, FileCode2, LayoutTemplate, Loader2, Mail, MousePointerClick, Pause, Play, Plus, Search, Send, Trash2, XCircle } from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useToast } from "@/components/ToastProvider";
import { BounceWarning, EmailUsageCard, StatusBadge, dateTime, int, pct, type EmailCampaignRow } from "@/components/email-marketing/shared";
import { EMAIL_STARTERS } from "@/lib/email-marketing/starters";
import type { EmailUsage } from "@/lib/email-marketing/limits";

type Template = { id: string; name: string; subject: string; mode: string; updatedAt: string };
type ListResponse = { campaigns: EmailCampaignRow[]; usage: EmailUsage; sender: { address: string; name: string }; webhookConfigured: boolean; tracking: { open: boolean; click: boolean } | null };

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !body) throw new Error(body?.error ?? "Não foi possível concluir agora.");
  return body;
}

/** E-mail marketing: campanhas montadas no editor (arrastar e soltar ou HTML) e enviadas pelo Resend dentro da cota. */
export default function EmailMarketingPage() {
  const router = useRouter();
  const toast = useToast();
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"campaigns" | "templates">("campaigns");
  const [templates, setTemplates] = useState<Template[]>([]);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState<{ templateId?: string } | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; description: string; label: string; destructive?: boolean; run: () => Promise<void> } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, tpl] = await Promise.all([api<ListResponse>("/api/email-marketing/campaigns"), api<{ templates: Template[] }>("/api/email-marketing/templates")]);
      setData(list);
      setTemplates(tpl.templates);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- primeira carga da lista
    void load();
  }, [load]);

  // Atualiza sozinho enquanto há envio em andamento.
  const live = data?.campaigns.some((item) => ["sending", "scheduled", "preparing"].includes(item.status));
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => void load(), 10_000);
    return () => clearInterval(timer);
  }, [live, load]);

  const rows = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase("pt-BR");
    return (data?.campaigns ?? []).filter((item) => !needle || `${item.name} ${item.subject}`.toLocaleLowerCase("pt-BR").includes(needle));
  }, [data, search]);

  const control = async (id: string, action: "pause" | "resume" | "cancel") => {
    setBusy(id);
    try {
      await api(`/api/email-marketing/campaigns/${id}/send`, { method: "POST", body: JSON.stringify({ action }) });
      toast.success(action === "pause" ? "Envio pausado" : action === "resume" ? "Envio retomado" : "Envio cancelado");
      await load();
    } catch (cause) {
      toast.error("Campanha", cause instanceof Error ? cause.message : "Falhou.");
    } finally {
      setBusy(null);
    }
  };

  const duplicate = async (row: EmailCampaignRow) => {
    setBusy(row.id);
    try {
      const created = await api<{ id: string }>("/api/email-marketing/campaigns", { method: "POST", body: JSON.stringify({ name: `${row.name} (cópia)`.slice(0, 200), duplicateOf: row.id }) });
      router.push(`/campanhas/email/${created.id}`);
    } catch (cause) {
      toast.error("Duplicar", cause instanceof Error ? cause.message : "Falhou.");
      setBusy(null);
    }
  };

  const totals = useMemo(() => {
    const list = data?.campaigns ?? [];
    return list.reduce((acc, item) => ({
      sent: acc.sent + (item.stats?.sent ?? 0),
      delivered: acc.delivered + (item.stats?.delivered ?? 0),
      bounced: acc.bounced + (item.stats?.bounced ?? 0),
      opened: acc.opened + (item.stats?.opened ?? 0),
      clicked: acc.clicked + (item.stats?.clicked ?? 0),
    }), { sent: 0, delivered: 0, bounced: 0, opened: 0, clicked: 0 });
  }, [data]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="E-mail marketing"
        description="Monte e-mails bonitos arrastando blocos ou em HTML, teste na sua caixa e dispare para segmentos dentro da cota do plano."
        back={<Link href="/campanhas" className="mb-1 inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-slate-500 hover:text-[#002187]"><ArrowLeft className="h-3.5 w-3.5" />Campanhas e disparos</Link>}
      >
        <button type="button" onClick={() => setCreating({})} className={pagePrimaryButton}>
          <Plus className="h-4 w-4" />Nova campanha
        </button>
      </PageHeader>

      {data && !data.sender.address && (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-[#F7915E]/40 bg-[#F7915E]/10 p-3 text-xs text-[#9a3d12]"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />O remetente (RESEND_FROM) não está configurado no servidor: os envios vão falhar até configurar.</p>
      )}

      {data?.campaigns.map((item) => <BounceWarning key={item.id} status={item.status} stats={item.stats} name={item.name} />)}

      <div className="grid gap-4 lg:grid-cols-[2fr_3fr]">
        <EmailUsageCard usage={data?.usage ?? null} />
        <section aria-label="Resultados" className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:grid-cols-4 dark:border-slate-800 dark:bg-[#07194f]">
          {[
            { label: "Enviados", value: int(totals.sent), icon: Send },
            { label: "Entregues", value: pct(totals.delivered, totals.sent), icon: Mail },
            { label: "Abertura", value: pct(totals.opened, totals.delivered), icon: Mail },
            { label: "Cliques", value: pct(totals.clicked, totals.delivered), icon: MousePointerClick },
          ].map((card) => (
            <div key={card.label} className="min-w-0 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
              <p className="flex items-center gap-1.5 truncate text-[11px] font-semibold text-slate-500 dark:text-slate-400"><card.icon className="h-3.5 w-3.5 shrink-0" />{card.label}</p>
              <p className="mt-1 text-lg font-bold tabular-nums text-slate-900 dark:text-white">{card.value}</p>
            </div>
          ))}
          {totals.sent >= 50 && totals.bounced / totals.sent > 0.05 && (
            <p role="alert" className="col-span-full flex items-start gap-1.5 break-words text-[11px] font-medium text-[#9a3d12] dark:text-[#F7915E]"><AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />{int(totals.bounced)} e-mails voltaram ({pct(totals.bounced, totals.sent)}). Acima de 5% o Resend pode suspender os envios: limpe a lista antes de continuar.</p>
          )}
          {data?.tracking && !(data.tracking.open && data.tracking.click) && (
            <p className="col-span-full break-words text-[11px] text-slate-400">O rastreio de {[!data.tracking.open && "aberturas", !data.tracking.click && "cliques"].filter(Boolean).join(" e ")} está desligado no domínio do Resend: esses números só contam para e-mails enviados depois de ligar.</p>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-[#07194f]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-3 dark:border-slate-800">
          <div role="tablist" className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {([["campaigns", "Campanhas", Send], ["templates", "Modelos salvos", LayoutTemplate]] as const).map(([key, label, Icon]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${tab === key ? "bg-white text-[#051647] shadow-sm dark:bg-slate-700 dark:text-white" : "text-slate-500 hover:text-slate-800 dark:text-slate-400"}`}>
                <Icon className="h-3.5 w-3.5" />{label}
              </button>
            ))}
          </div>
          {tab === "campaigns" && (
            <label className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar campanha" className="h-9 w-56 rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-sm dark:border-slate-700 dark:bg-slate-900" />
            </label>
          )}
        </div>

        {error ? (
          <p role="alert" className="p-6 text-sm text-[#9a3d12]">{error}</p>
        ) : !data ? (
          <div className="grid place-items-center p-10"><Loader2 className="h-6 w-6 animate-spin text-[#002187]" /></div>
        ) : tab === "campaigns" ? (
          rows.length === 0 ? (
            <div className="p-10 text-center">
              <Mail className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">Nenhuma campanha de e-mail ainda</p>
              <p className="text-xs text-slate-500">Comece por um modelo pronto (promoção, novidades, aniversário) e ajuste do seu jeito.</p>
              <button type="button" onClick={() => setCreating({})} className="mt-4 inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#C4D600] px-4 text-sm font-semibold text-[#051647] hover:brightness-95"><Plus className="h-4 w-4" />Criar a primeira</button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-sm">
                <thead className="bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">Campanha</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Público</th>
                    <th className="px-3 py-2.5 text-right">Enviados</th>
                    <th className="px-3 py-2.5 text-right">Abertura</th>
                    <th className="px-3 py-2.5 text-right">Cliques</th>
                    <th className="px-3 py-2.5">Data</th>
                    <th className="px-3 py-2.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rows.map((row) => {
                    const stats = row.stats;
                    const progress = stats && stats.total > 0 ? Math.round(((stats.total - stats.queued) / stats.total) * 100) : 0;
                    return (
                      <tr key={row.id} className="cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/40" onClick={() => router.push(`/campanhas/email/${row.id}`)}>
                        <td className="max-w-[280px] px-4 py-3">
                          <p className="truncate font-semibold text-slate-900 dark:text-white">{row.name}</p>
                          <p className="truncate text-xs text-slate-500 dark:text-slate-400">{row.subject || "Sem assunto"}</p>
                          {row.note && <p className="mt-0.5 break-words text-[11px] text-[#9a3d12] dark:text-[#F7915E]">{row.note}</p>}
                        </td>
                        <td className="px-3 py-3">
                          <StatusBadge status={row.status} />
                          {["sending", "paused"].includes(row.status) && stats && (
                            <div className="mt-1.5 h-1 w-24 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"><div className="h-full bg-[#002187] dark:bg-[#C4D600]" style={{ width: `${progress}%` }} /></div>
                          )}
                        </td>
                        <td className="max-w-[200px] px-3 py-3 text-xs text-slate-600 dark:text-slate-300"><span className="line-clamp-2 break-words">{row.audience?.label || "—"}</span></td>
                        <td className="px-3 py-3 text-right tabular-nums">{stats ? `${int(stats.sent)}${stats.total ? ` / ${int(stats.total)}` : ""}` : "—"}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{stats ? pct(stats.opened, stats.delivered) : "—"}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{stats ? pct(stats.clicked, stats.delivered) : "—"}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-500">{row.status === "scheduled" ? `Agendada ${dateTime(row.scheduledAt)}` : dateTime(row.startedAt ?? row.createdAt)}</td>
                        <td className="px-3 py-3" onClick={(event) => event.stopPropagation()}>
                          <div className="flex justify-end gap-1">
                            {busy === row.id && <Loader2 className="h-4 w-4 animate-spin self-center text-slate-400" />}
                            {row.status === "sending" && <IconButton label="Pausar" icon={Pause} onClick={() => control(row.id, "pause")} />}
                            {row.status === "paused" && <IconButton label="Retomar" icon={Play} onClick={() => control(row.id, "resume")} />}
                            {["sending", "paused", "scheduled"].includes(row.status) && (
                              <IconButton label="Cancelar envio" icon={XCircle} onClick={() => setConfirm({ title: "Cancelar o envio?", description: "Quem ainda não recebeu fica sem o e-mail. Os já enviados continuam contando.", label: "Cancelar envio", destructive: true, run: () => control(row.id, "cancel") })} />
                            )}
                            <IconButton label="Duplicar" icon={Copy} onClick={() => duplicate(row)} />
                            {!["sending", "paused", "scheduled", "preparing"].includes(row.status) && (
                              <IconButton label="Excluir" icon={Trash2} danger onClick={() => setConfirm({
                                title: `Excluir "${row.name}"?`,
                                description: row.status === "draft" ? "O rascunho será apagado." : "A campanha e o histórico de envios dela serão apagados.",
                                label: "Excluir",
                                destructive: true,
                                run: async () => {
                                  await api(`/api/email-marketing/campaigns/${row.id}`, { method: "DELETE" });
                                  toast.success("Campanha excluída");
                                  await load();
                                },
                              })} />
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : templates.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            <LayoutTemplate className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-2">Nenhum modelo salvo. No editor, use <b>Salvar como modelo</b> para reaproveitar um layout.</p>
          </div>
        ) : (
          <ul className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((template) => (
              <li key={template.id} className="flex min-w-0 flex-col rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-slate-900 dark:text-white">{template.mode === "html" ? <FileCode2 className="h-4 w-4 shrink-0" /> : <LayoutTemplate className="h-4 w-4 shrink-0" />}{template.name}</p>
                <p className="mt-0.5 truncate text-xs text-slate-500">{template.subject || "Sem assunto"}</p>
                <p className="mt-0.5 text-[11px] text-slate-400">Atualizado {dateTime(template.updatedAt)}</p>
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={() => setCreating({ templateId: template.id })} className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#051647] px-3 text-xs font-semibold text-white hover:bg-[#002187]"><Plus className="h-3.5 w-3.5" />Usar</button>
                  <button type="button" aria-label="Excluir modelo" title="Excluir modelo" onClick={() => setConfirm({
                    title: `Excluir o modelo "${template.name}"?`, description: "Campanhas já criadas com ele não mudam.", label: "Excluir", destructive: true,
                    run: async () => { await api(`/api/email-marketing/templates/${template.id}`, { method: "DELETE" }); toast.success("Modelo excluído"); await load(); },
                  })} className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg border border-slate-200 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:border-slate-700"><Trash2 className="h-4 w-4" /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {creating && <CreateDialog templates={templates} templateId={creating.templateId} onClose={() => setCreating(null)} onCreated={(id) => router.push(`/campanhas/email/${id}`)} />}
      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          description={confirm.description}
          confirmLabel={confirm.label}
          variant={confirm.destructive ? "destructive" : "default"}
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            try {
              await confirm.run();
              setConfirm(null);
            } catch (cause) {
              toast.error("Não foi possível", cause instanceof Error ? cause.message : "Falhou.");
            }
          }}
        />
      )}
    </div>
  );
}

function IconButton({ label, icon: Icon, onClick, danger = false }: { label: string; icon: typeof Send; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={`grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 ${danger ? "hover:!bg-red-50 hover:text-red-600" : "hover:text-[#002187]"}`}>
      <Icon className="h-4 w-4" />
    </button>
  );
}

function CreateDialog({ templates, templateId, onClose, onCreated }: { templates: Template[]; templateId?: string; onClose: () => void; onCreated: (id: string) => void }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [choice, setChoice] = useState<string>(templateId ? `tpl:${templateId}` : "starter:promo");
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const [kind, id] = choice.split(":");
      const created = await api<{ id: string }>("/api/email-marketing/campaigns", { method: "POST", body: JSON.stringify({ name: name.trim(), ...(kind === "tpl" ? { templateId: id } : { starterId: id }) }) });
      onCreated(created.id);
    } catch (cause) {
      toast.error("Nova campanha", cause instanceof Error ? cause.message : "Falhou.");
      setSaving(false);
    }
  };

  const options = [
    ...EMAIL_STARTERS.map((starter) => ({ value: `starter:${starter.id}`, title: starter.name, hint: starter.description, icon: LayoutTemplate })),
    ...templates.map((template) => ({ value: `tpl:${template.id}`, title: template.name, hint: "Modelo salvo", icon: template.mode === "html" ? FileCode2 : LayoutTemplate })),
  ];

  return (
    <EntityDialog titleId="email-create" title="Nova campanha de e-mail" description="Dê um nome e escolha por onde começar. Tudo pode ser mudado no editor." onClose={onClose} size="center">
      <form onSubmit={submit} className="space-y-4">
        <label className="block">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Nome da campanha (interno)</span>
          <input autoFocus required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex.: Promoção de dezembro" className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-900" />
        </label>
        <fieldset>
          <legend className="text-xs font-semibold text-slate-700 dark:text-slate-200">Começar com</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {options.map((option) => (
              <label key={option.value} className={`flex min-w-0 cursor-pointer items-start gap-2 rounded-xl border p-3 ${choice === option.value ? "border-[#002187] bg-[#002187]/5 dark:border-[#C4D600]" : "border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"}`}>
                <input type="radio" name="start" value={option.value} checked={choice === option.value} onChange={() => setChoice(option.value)} className="sr-only" />
                <option.icon className="mt-0.5 h-4 w-4 shrink-0 text-[#002187] dark:text-[#C4D600]" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">{option.title}</span>
                  <span className="block break-words text-xs text-slate-500">{option.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-10 cursor-pointer rounded-lg border border-slate-200 px-4 text-sm font-medium dark:border-slate-700">Cancelar</button>
          <button type="submit" disabled={saving || !name.trim()} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#051647] px-4 text-sm font-semibold text-white hover:bg-[#002187] disabled:cursor-not-allowed disabled:opacity-60">
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}Abrir editor
          </button>
        </div>
      </form>
    </EntityDialog>
  );
}
