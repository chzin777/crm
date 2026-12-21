"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, ArrowRight, Check, Clock3 } from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import { ReleaseArtwork } from "@/components/release-notes/ReleaseArtwork";
import type { ReleaseItem } from "@/lib/release-notes";

type Release = { id: string; version: string; items: ReleaseItem[] };

/** Novidades da versão: aparece uma vez por pessoa ao entrar no CRM; fechar de qualquer forma marca como vista. */
export function ReleaseNotes() {
  const router = useRouter();
  const still = useReducedMotion();
  const [release, setRelease] = useState<Release | null>(null);
  const [index, setIndex] = useState(0);
  const primary = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let active = true;
    // Deixa a tela inicial aparecer antes do popup.
    const timer = window.setTimeout(() => {
      fetch("/api/me/novidades", { cache: "no-store" })
        .then(async (response) => (response.ok ? ((await response.json()) as { data: Release }).data : null))
        .then((data) => { if (active && data?.items.length) setRelease(data); })
        .catch(() => undefined);
    }, 1200);
    return () => { active = false; window.clearTimeout(timer); };
  }, []);

  const close = useCallback(() => {
    setRelease(null);
    void fetch("/api/me/novidades", { method: "POST" }).catch(() => undefined);
  }, []);

  const total = release?.items.length ?? 0;
  useEffect(() => {
    if (!total) return;
    primary.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
      if (event.key === "ArrowRight") setIndex((value) => Math.min(total - 1, value + 1));
      if (event.key === "ArrowLeft") setIndex((value) => Math.max(0, value - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [total, close]);

  if (!release) return null;
  const item = release.items[index];
  const last = index === total - 1;

  return (
    <EntityDialog
      titleId="release-notes-title"
      title="Novidades do CRM"
      description="O que mudou nesta versão"
      size="center"
      onClose={close}
      header={
        <div className="flex min-w-0 items-center gap-3">
          <Image src="/logos/simbolo-oticas-brasil.png" alt="" width={36} height={36} className="h-9 w-9 shrink-0 object-contain" />
          <div className="min-w-0">
            <p aria-hidden="true" className="text-lg font-extrabold leading-tight tracking-tight text-[#051647] dark:text-white">Tem novidade no CRM</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">Novidades da versão {release.version}</p>
          </div>
        </div>
      }
    >
      <div className="grid min-h-0 gap-5 md:grid-cols-2 md:gap-7">
        <div className="relative h-60 overflow-hidden rounded-2xl bg-[#051647] p-5 md:h-[23rem]">
          <span aria-hidden="true" className="absolute -right-20 -top-20 h-56 w-56 rounded-full bg-[#002187]" />
          <span aria-hidden="true" className="absolute -bottom-24 -left-16 h-52 w-52 rounded-full border-[28px] border-[#002187]/70" />
          <div key={item.art} className="relative h-full"><ReleaseArtwork art={item.art} /></div>
        </div>

        <div className="flex min-w-0 flex-col">
          <div className="min-h-[10.5rem] flex-1 md:pt-4" aria-live="polite">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={item.art} initial={still ? false : { opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} exit={still ? undefined : { opacity: 0, x: -14 }} transition={{ duration: 0.18 }}>
                <h3 className="text-balance text-2xl font-extrabold leading-tight tracking-tight text-[#051647] dark:text-white">{item.title}</h3>
                <p className="mt-3 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">{item.text}</p>
                {item.notice && <p className="mt-3 flex items-start gap-2 rounded-xl border border-[#F7915E]/60 bg-[#F7915E]/10 p-3 text-sm leading-snug text-slate-700 dark:text-slate-200"><Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-[#F7915E]" /><span><strong className="font-bold">Em implantação.</strong> {item.notice}</span></p>}
                <button type="button" onClick={() => { close(); router.push(item.href); }} className="mt-4 inline-flex cursor-pointer items-center gap-1.5 text-sm font-bold text-[#002187] underline-offset-4 hover:underline dark:text-[#C4D600]">{item.action}<ArrowRight className="h-4 w-4" /></button>
              </motion.div>
            </AnimatePresence>
          </div>

          <div className="mt-5 flex items-center justify-between gap-3">
            <div className="flex items-center" role="group" aria-label="Novidades">
              {release.items.map((entry, position) => (
                <button key={entry.art} type="button" onClick={() => setIndex(position)} aria-label={`${position + 1} de ${total}: ${entry.title}`} aria-current={position === index ? "true" : undefined} className="grid h-8 cursor-pointer place-items-center px-1">
                  <span className={`block h-2 rounded-full transition-all duration-300 ${position === index ? "w-6 bg-[#002187] dark:bg-[#C4D600]" : "w-2 bg-slate-300 dark:bg-white/25"}`} />
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              {index > 0 && <button type="button" onClick={() => setIndex(index - 1)} aria-label="Novidade anterior" className="grid h-11 w-11 cursor-pointer place-items-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-white/15 dark:text-slate-200 dark:hover:bg-white/5"><ArrowLeft className="h-4 w-4" /></button>}
              <button ref={primary} type="button" onClick={() => (last ? close() : setIndex(index + 1))} className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#C4D600] px-5 text-sm font-bold text-[#051647] transition-colors hover:bg-[#b3c400]">
                {last ? <>Entendi<Check className="h-4 w-4" /></> : <>Próxima<ArrowRight className="h-4 w-4" /></>}
              </button>
            </div>
          </div>
        </div>
      </div>
    </EntityDialog>
  );
}
