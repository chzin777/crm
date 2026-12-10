"use client";
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ChevronDown, Clock, Send, ShieldCheck } from "lucide-react";
import { ATTENDANT_FIELDS, attendantValues, fillAttendantTokens } from "@/lib/attendant-variables";
import { ownTemplates } from "@/lib/meta-sample-templates";
import { templateLabel } from "@/lib/chat/resume-templates";

type Template = { name: string; language: string; status: string; body: string };

export type TemplateChoice = { name: string; language: string; params: string[] };

type CommercialVariables = { model: string; store: string; city: string };

export function TemplatePicker({ onSend, requireNotice = true, customerName, agentName, conversationId, storeName }: { onSend: (template: TemplateChoice) => Promise<void>; requireNotice?: boolean; customerName?: string | null; agentName?: string | null; conversationId?: string | null; storeName?: string | null }) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [selected, setSelected] = useState("");
  const [params, setParams] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [commercial, setCommercial] = useState<CommercialVariables | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [explain, setExplain] = useState(false);

  // Reengajamento de lead expirado: modelo consultado e loja/região vêm da conversa (catálogo, funil de vendas).
  useEffect(() => {
    if (!conversationId) return;
    let active = true;
    fetch(`/api/chat/conversations/${conversationId}/brief?variables=1`)
      .then(async (response) => (response.ok ? ((await response.json()) as { variables?: CommercialVariables }) : {}))
      .then((data) => { if (active && data.variables) setCommercial(data.variables); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [conversationId]);

  // Janela de 24h encerrada: só os modelos de saudação/retomada (configurados ou escolha automática no servidor).
  useEffect(() => {
    let active = true;
    fetch(requireNotice ? "/api/chat/resume-templates" : "/api/whatsapp/templates")
      .then(async (response) => {
        const data = (await response.json()) as { data?: Template[]; error?: string };
        if (!active) return;
        if (!response.ok) setError(data.error ?? "Não foi possível carregar os modelos.");
        else setTemplates(ownTemplates(data.data).filter((item) => item.status === "APPROVED"));
        setLoaded(true);
      })
      .catch(() => {
        if (active) { setError("Não foi possível carregar os modelos."); setLoaded(true); }
      });
    return () => {
      active = false;
    };
  }, [requireNotice]);

  const template = templates.find((item) => `${item.name}|${item.language}` === selected);
  const count = useMemo(() => new Set(template?.body.match(/\{\{\d+\}\}/g) ?? []).size, [template]);

  // Variáveis do cliente e do atendente (operador logado): {{nome_atendente}} e afins viram o valor real no envio.
  const attendant = useMemo(() => attendantValues(agentName), [agentName]);
  const resolve = (value: string) => {
    const customer = (customerName ?? "").trim();
    return fillAttendantTokens(value, attendant)
      .replace(/\{\{\s*primeiro_nome\s*\}\}/gi, customer.split(/\s+/)[0] ?? "")
      .replace(/\{\{\s*nome\s*\}\}/gi, customer)
      .replace(/\{\{\s*modelo_consultado\s*\}\}/gi, commercial?.model ?? "")
      .replace(/\{\{\s*unidade\s*\}\}/gi, unit);
  };
  const unit = (commercial?.store || storeName || commercial?.city || "").trim();
  const sources = [
    ...(customerName?.trim() ? [{ label: "Nome do cliente", value: "{{nome}}" }, { label: "Primeiro nome do cliente", value: "{{primeiro_nome}}" }] : []),
    ...(commercial?.model ? [{ label: "Modelo consultado", value: "{{modelo_consultado}}" }] : []),
    ...(unit ? [{ label: "Unidade", value: "{{unidade}}" }] : []),
    ...ATTENDANT_FIELDS.map((item) => ({ label: item.label, value: `{{${item.value}}}` })),
  ];
  // Preenchimento automático ao escolher o modelo: {{1}} nome, {{2}} modelo consultado, {{3}} unidade (o atendente ajusta).
  const autoFill = (choice: Template | undefined) => {
    if (!choice) return [];
    const total = new Set(choice.body.match(/\{\{\d+\}\}/g) ?? []).size;
    const defaults = [customerName?.trim() ? "{{primeiro_nome}}" : "", commercial?.model ? "{{modelo_consultado}}" : "", unit ? "{{unidade}}" : ""];
    return Array.from({ length: total }, (_, index) => defaults[index] ?? "");
  };
  const setParam = (index: number, value: string) => setParams((current) => { const next = [...current]; next[index] = value; return next; });
  const preview = template
    ? template.body.replace(/\{\{(\d+)\}\}/g, (mark, number: string) => resolve(params[Number(number) - 1] ?? "").trim() || mark)
    : "";

  const send = async () => {
    if (!template || sending) return;
    setSending(true);
    await onSend({ name: template.name, language: template.language, params: Array.from({ length: count }, (_, index) => resolve(params[index] ?? "").trim()) });
    setSending(false);
  };

  const field = "h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]";

  const choose = (value: string) => { setSelected(value); setParams(autoFill(templates.find((item) => `${item.name}|${item.language}` === value))); };

  return (
    <div className={requireNotice ? "mx-auto max-h-[min(58dvh,560px)] w-full max-sm:max-h-[50dvh] [@media(max-height:780px)]:max-h-[44dvh] max-w-3xl min-w-0 overflow-y-auto overscroll-contain rounded-2xl border border-[#F7915E]/45 bg-white shadow-sm dark:border-[#F7915E]/40 dark:bg-[#07194f]" : "space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-700/80 dark:bg-white/[0.03]"}>
      {requireNotice && (
        <div role="status" className="border-b border-[#F7915E]/25 bg-[#F7915E]/10 px-3 py-2.5 sm:px-4 [@media(max-height:780px)]:py-2">
          <div className="flex min-w-0 items-start gap-2.5">
            <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#F7915E]/20 text-[#c2541f] dark:text-[#F7915E]"><Clock className="h-4 w-4" /></span>
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-semibold text-[#051647] dark:text-white">Janela de 24h do WhatsApp encerrada</p>
              <p className="break-words text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {/* Celular e telas baixas (14" 720px): texto curto para não apertar o histórico. */}
                <span className="max-sm:hidden [@media(max-height:780px)]:hidden">Não é erro do sistema. O cliente não responde há mais de 24h, e por isso o WhatsApp só deixa enviar um modelo aprovado. <span className="font-semibold text-[#051647] dark:text-white">Envie um modelo de retomada abaixo</span> e, quando o cliente responder, a digitação livre volta sozinha.</span>
                <span className="hidden max-sm:inline [@media(max-height:780px)]:inline">Não é erro: o cliente está há mais de 24h sem responder. <span className="font-semibold text-[#051647] dark:text-white">Envie um modelo de retomada</span> e a digitação volta quando ele responder.</span>{" "}
                <button type="button" onClick={() => setExplain((value) => !value)} aria-expanded={explain} className="inline-flex cursor-pointer items-center gap-0.5 whitespace-nowrap text-[11px] font-semibold text-[#002187] hover:underline dark:text-[#C4D600]">
                  {explain ? "Ocultar detalhes" : "Por que?"}<ChevronDown className={`h-3.5 w-3.5 transition-transform ${explain ? "rotate-180" : ""}`} />
                </button>
              </p>
              {explain && (
                <ul className="mt-1.5 space-y-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                  <li className="flex min-w-0 gap-1.5"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#002187] dark:text-[#C4D600]" /><span className="min-w-0 break-words">É uma regra oficial do WhatsApp (Meta) para empresas: 24 horas depois da última mensagem do cliente, mensagens livres ficam bloqueadas.</span></li>
                  <li className="flex min-w-0 gap-1.5"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#002187] dark:text-[#C4D600]" /><span className="min-w-0 break-words">Só modelos aprovados pela Meta podem iniciar o contato de novo. Por isso aparecem aqui apenas os de saudação e retomada de atendimento.</span></li>
                  <li className="flex min-w-0 gap-1.5"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#002187] dark:text-[#C4D600]" /><span className="min-w-0 break-words">A aba Nota interna continua liberada para registrar anotações da equipe.</span></li>
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
      <div className={requireNotice ? "space-y-2.5 p-3 sm:px-4 [@media(max-height:780px)]:space-y-2 [@media(max-height:780px)]:py-2" : "space-y-2"}>
      {error && <p className="text-xs text-red-600 dark:text-red-300">{error}</p>}
      {requireNotice ? (
        <div className="min-w-0">
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">1. Escolha o modelo de retomada</p>
          {!loaded ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">Carregando modelos...</p>
          ) : templates.length === 0 && !error ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">Nenhum modelo de retomada aprovado. Peça ao gestor para criar um em Modelos WhatsApp.</p>
          ) : (
            <div role="radiogroup" aria-label="Modelo de retomada" className="grid max-h-36 min-w-0 [@media(max-height:780px)]:max-h-[4.5rem] gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
              {templates.map((item) => {
                const value = `${item.name}|${item.language}`;
                const active = value === selected;
                return (
                  <button key={value} type="button" role="radio" aria-checked={active} onClick={() => choose(value)} className={`flex min-w-0 cursor-pointer items-start gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors ${active ? "border-[#002187] bg-[#002187]/5 dark:border-[#C4D600] dark:bg-[#C4D600]/10" : "border-slate-200 hover:border-[#002187]/50 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-white/5"}`}>
                    <CheckCircle2 className={`mt-0.5 h-4 w-4 shrink-0 ${active ? "text-[#002187] dark:text-[#C4D600]" : "text-slate-300 dark:text-slate-600"}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold text-slate-900 dark:text-white">{templateLabel(item.name)}</span>
                      <span className="line-clamp-2 break-words text-[11px] leading-snug text-slate-500 dark:text-slate-400">{item.body}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <select aria-label="Modelo" value={selected} onChange={(event) => choose(event.target.value)} className={`${field} cursor-pointer bg-white! dark:bg-slate-800!`}>
          <option value="">Selecione um modelo</option>
          {templates.map((item) => <option key={`${item.name}|${item.language}`} value={`${item.name}|${item.language}`}>{item.name} ({item.language})</option>)}
        </select>
      )}
      {template && (
        <div className="min-w-0">
          {requireNotice && <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">2. Confira a mensagem que o cliente vai receber</p>}
          <div className="flex justify-end">
            <p aria-label="Pré-visualização do modelo" className="max-h-28 max-w-[92%] overflow-y-auto whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm bg-[#C4D600]/25 px-3 py-2 text-xs leading-relaxed text-slate-800 sm:max-w-[85%] dark:bg-[#C4D600]/15 dark:text-slate-100">{preview}</p>
          </div>
        </div>
      )}
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="space-y-1">
          <input aria-label={`Variável ${index + 1}`} placeholder={`Variável {{${index + 1}}}`} value={params[index] ?? ""} onChange={(event) => setParam(index, event.target.value)} className={field} />
          {sources.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {sources.map((source) => (
                <button key={source.label} type="button" onClick={() => setParam(index, source.value)} title={source.value} className="cursor-pointer rounded-full border border-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:border-[#002187] hover:text-[#002187] dark:border-slate-700 dark:text-slate-300 dark:hover:border-[#C4D600] dark:hover:text-[#C4D600]">
                  {source.label}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
      <div className={requireNotice ? "sticky bottom-0 -mx-3 -mb-3 flex items-center justify-end gap-2 border-t border-slate-100 bg-white/95 px-3 py-2 backdrop-blur sm:-mx-4 sm:px-4 dark:border-slate-800 dark:bg-[#07194f]/95" : "flex justify-end"}>
        {requireNotice && !template && <span className="min-w-0 flex-1 truncate text-[11px] text-slate-500 dark:text-slate-400">Selecione um modelo para ver a prévia</span>}
        <button type="button" onClick={() => void send()} disabled={!template || sending || Array.from({ length: count }).some((_, index) => !resolve(params[index] ?? "").trim())} className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#C4D600] px-4 text-sm font-semibold text-[#051647] hover:bg-[#b3c400] disabled:cursor-not-allowed disabled:opacity-50">
          <Send className="h-4 w-4" />
          {sending ? "Enviando..." : "Enviar modelo"}
        </button>
      </div>
      </div>
    </div>
  );
}
