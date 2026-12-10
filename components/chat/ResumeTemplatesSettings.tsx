"use client";
import { useEffect, useMemo, useState } from "react";
import { CheckSquare, Clock, Square } from "lucide-react";
import { SettingCard } from "@/components/chat/MenuFormParts";
import { ownTemplates } from "@/lib/meta-sample-templates";
import { looksLikeResumeTemplate, pickResumeTemplates, templateLabel } from "@/lib/chat/resume-templates";

type Template = { name: string; language: string; status: string; body: string; category?: string | null };

/**
 * Modelos oferecidos no /chat quando a janela de 24h fecha. Nada marcado: o sistema escolhe sozinho os de
 * saudação/retomada pelo nome e texto (campanha, cobrança, pedido e NPS ficam de fora).
 */
export function ResumeTemplatesSettings({ value, onChange }: { value: string[]; onChange: (value: string[]) => void }) {
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/whatsapp/templates")
      .then(async (response) => {
        const data = (await response.json()) as { data?: Template[]; error?: string };
        if (!active) return;
        if (!response.ok) setError(data.error ?? "Não foi possível carregar os modelos.");
        else setTemplates(ownTemplates(data.data).filter((item) => item.status === "APPROVED"));
      })
      .catch(() => { if (active) setError("Não foi possível carregar os modelos."); });
    return () => { active = false; };
  }, []);

  const offered = useMemo(() => (templates ? pickResumeTemplates(templates, value) : null), [templates, value]);
  const offeredKeys = new Set((offered?.templates ?? []).map((item) => `${item.name}|${item.language}`));
  const isChecked = (item: Template) => value.includes(item.name) || value.includes(`${item.name}|${item.language}`);
  const toggle = (item: Template) => onChange(isChecked(item) ? value.filter((entry) => entry !== item.name && entry !== `${item.name}|${item.language}`) : [...value, item.name]);
  const sorted = useMemo(() => [...(templates ?? [])].sort((a, b) => Number(looksLikeResumeTemplate(b)) - Number(looksLikeResumeTemplate(a)) || a.name.localeCompare(b.name)), [templates]);

  return (
    <SettingCard
      icon={Clock}
      title="Retomada da janela de 24h"
      description="Modelos que o atendente pode enviar no /chat quando o cliente não responde há mais de 24h."
      tip="Nada marcado: o sistema escolhe sozinho os modelos de saudação e retomada pelo nome e pelo texto. Campanhas, cobrança, avisos de pedido e NPS ficam de fora."
    >
      {error && <p className="text-xs text-red-600 dark:text-red-300">{error}</p>}
      {!templates && !error && <p className="text-xs text-slate-500 dark:text-slate-400">Carregando modelos aprovados...</p>}
      {templates && (
        <>
          <p className="mb-2 text-xs text-slate-600 dark:text-slate-300">
            {value.length === 0
              ? offered?.source === "automatic" ? `Escolha automática: ${offeredKeys.size} ${offeredKeys.size === 1 ? "modelo" : "modelos"} de retomada. Marque abaixo para definir a lista você mesmo.` : "Nenhum modelo de retomada reconhecido: o atendente vê todos os aprovados. Marque abaixo os de saudação/retomada."
              : `${value.length} ${value.length === 1 ? "modelo escolhido" : "modelos escolhidos"}. Desmarque todos para voltar à escolha automática.`}
          </p>
          <ul className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
            {sorted.map((item) => {
              const checked = isChecked(item);
              const offeredNow = offeredKeys.has(`${item.name}|${item.language}`);
              const Icon = checked ? CheckSquare : Square;
              return (
                <li key={`${item.name}|${item.language}`}>
                  <button type="button" role="checkbox" aria-checked={checked} onClick={() => toggle(item)} className={`flex w-full min-w-0 cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors ${checked ? "border-[#002187] bg-[#002187]/5 dark:border-[#C4D600] dark:bg-[#C4D600]/10" : "border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-white/5"}`}>
                    <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${checked ? "text-[#002187] dark:text-[#C4D600]" : "text-slate-400"}`} />
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">{templateLabel(item.name)}</span>
                        {item.category && <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-white/10 dark:text-slate-300">{item.category === "MARKETING" ? "Marketing" : item.category === "UTILITY" ? "Utilidade" : item.category}</span>}
                        {value.length === 0 && offeredNow && <span className="rounded-full bg-[#C4D600]/25 px-1.5 py-0.5 text-[10px] font-semibold text-[#051647] dark:text-[#C4D600]">Oferecido agora</span>}
                      </span>
                      <span className="line-clamp-2 break-words text-xs text-slate-500 dark:text-slate-400">{item.body}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </SettingCard>
  );
}
