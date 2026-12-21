"use client";

import { motion, useReducedMotion } from "motion/react";
import { AtSign, Check, Clock3, EyeOff, Gift, Heart, Lightbulb, Link2, Megaphone, MessageCircle, MessageSquareReply, Mic, Search, Store, TrendingUp, TriangleAlert } from "lucide-react";
import type { ReleaseArt } from "@/lib/release-notes";

const LIME = "#C4D600";
const ORANGE = "#F7915E";

/** Cada parte entra em sequência; com "reduzir movimento", aparece pronta. */
function useReveal() {
  const still = useReducedMotion();
  return (order: number, from: { y?: number; scale?: number } = { y: 10 }) => ({
    initial: still ? false as const : { opacity: 0, ...from },
    animate: { opacity: 1, y: 0, scale: 1 },
    transition: { delay: 0.12 + order * 0.09, type: "spring" as const, stiffness: 260, damping: 22 },
  });
}

function SearchArt() {
  const reveal = useReveal();
  return (
    <div className="w-full max-w-[17rem] space-y-2">
      <motion.div {...reveal(0)} className="flex h-11 items-center gap-2.5 rounded-xl bg-white px-3.5 text-sm font-semibold text-[#051647] shadow-lg">
        <Search className="h-4 w-4 text-[#002187]" />maria<span className="-ml-2 h-4 w-0.5 animate-pulse bg-[#002187]" />
      </motion.div>
      {["w-28", "w-36", "w-24"].map((width, index) => (
        <motion.div key={width} {...reveal(index + 1)} className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 ${index === 0 ? "bg-[#C4D600]" : "bg-white/10"}`}>
          <span className={`h-7 w-7 shrink-0 rounded-full ${index === 0 ? "bg-[#051647]" : "bg-white/20"}`} />
          <span className="space-y-1.5"><span className={`block h-2 rounded-full ${width} ${index === 0 ? "bg-[#051647]" : "bg-white/50"}`} /><span className={`block h-1.5 w-20 rounded-full ${index === 0 ? "bg-[#051647]/40" : "bg-white/20"}`} /></span>
        </motion.div>
      ))}
    </div>
  );
}

function AgendaArt() {
  const reveal = useReveal();
  const marks: Record<number, string> = { 4: ORANGE, 9: LIME, 10: LIME, 17: ORANGE };
  return (
    <motion.div {...reveal(0)} className="w-full max-w-[17rem] rounded-2xl bg-white p-4 shadow-lg">
      <div className="mb-3 flex items-center justify-between"><span className="text-sm font-bold text-[#051647]">Dezembro</span><span className="rounded-full bg-[#002187]/10 px-2 py-0.5 text-[10px] font-bold text-[#002187]">4 retornos</span></div>
      <div className="grid grid-cols-7 gap-1.5">
        {Array.from({ length: 21 }, (_, index) => (
          <span key={index} className="relative grid aspect-square place-items-center rounded-lg bg-slate-100 text-[10px] font-semibold text-slate-500">
            {index + 7}
            {marks[index] && <motion.span {...reveal(Math.floor(index / 4) + 1, { scale: 0 })} className="absolute inset-0 grid place-items-center rounded-lg text-[#051647]" style={{ backgroundColor: marks[index] }}>{index + 7}</motion.span>}
          </span>
        ))}
      </div>
    </motion.div>
  );
}

function AudioArt() {
  const reveal = useReveal();
  const still = useReducedMotion();
  const bars = [10, 18, 26, 14, 30, 20, 34, 16, 24, 12, 28, 18, 10, 22, 14];
  return (
    <div className="flex w-full max-w-[17rem] flex-col gap-3">
      <motion.div {...reveal(0)} className="flex items-center gap-3 self-start rounded-2xl rounded-bl-md bg-white px-4 py-3 shadow-lg">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#002187] text-white"><Mic className="h-4 w-4" /></span>
        <span className="flex h-9 items-center gap-[3px]">
          {bars.map((height, index) => (
            <motion.span key={index} className="w-[3px] rounded-full bg-[#002187]" style={{ height }} animate={still ? undefined : { scaleY: [1, 0.45, 1] }} transition={{ duration: 0.9, repeat: 3, delay: index * 0.05 }} />
          ))}
        </span>
      </motion.div>
      <motion.p {...reveal(2)} className="self-start text-sm italic text-white/80">“Com certeza é dez!”</motion.p>
      <motion.div {...reveal(4, { scale: 0.7 })} className="flex items-center gap-3 self-end rounded-2xl rounded-br-md bg-[#C4D600] px-4 py-3 text-[#051647] shadow-lg">
        <span className="text-4xl font-extrabold leading-none">10</span><span className="text-xs font-bold leading-tight">Nota<br />registrada</span><Check className="h-5 w-5" />
      </motion.div>
    </div>
  );
}

function ReferralArt() {
  const reveal = useReveal();
  const steps = [{ icon: Megaphone, label: "Crie a campanha" }, { icon: Link2, label: "Envie os links" }, { icon: Gift, label: "Entregue os prêmios" }];
  return (
    <ol className="relative w-full max-w-[16rem] space-y-4">
      <span aria-hidden="true" className="absolute bottom-6 left-6 top-6 w-0.5 -translate-x-1/2 bg-white/20" />
      {steps.map(({ icon: Icon, label }, index) => (
        <motion.li key={label} {...reveal(index * 2)} className="relative flex items-center gap-4">
          <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-full ${index === 2 ? "bg-[#F7915E]" : "bg-[#C4D600]"} text-[#051647] shadow-lg`}><Icon className="h-5 w-5" /></span>
          <span className="text-sm font-bold text-white">{label}</span>
        </motion.li>
      ))}
    </ol>
  );
}

function SalesArt() {
  const still = useReducedMotion();
  const reveal = useReveal();
  const months = [38, 46, 42, 58, 52, 66, 61, 74, 70, 84, 90, 100];
  return (
    <div className="w-full max-w-[17rem]">
      <motion.div {...reveal(0)} className="mb-4 inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-[#051647]"><TrendingUp className="h-4 w-4 text-[#002187]" />Este ano</motion.div>
      <div className="flex h-36 items-end gap-1.5 border-b border-white/25">
        {months.map((height, index) => (
          <motion.span key={index} className="flex-1 origin-bottom rounded-t-md" style={{ height: `${height}%`, backgroundColor: index === 11 ? LIME : "rgba(255,255,255,.28)" }} initial={still ? false : { scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ delay: 0.15 + index * 0.04, type: "spring", stiffness: 200, damping: 20 }} />
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[10px] font-semibold text-white/60"><span>Jan</span><span>Dez</span></div>
    </div>
  );
}

function DirectsArt() {
  const reveal = useReveal();
  return (
    <div className="flex w-full max-w-[17rem] flex-col gap-3">
      <motion.div {...reveal(0)} className="flex items-center gap-2 self-center rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold text-white"><AtSign className="h-4 w-4 text-[#C4D600]" />Directs</motion.div>
      <motion.p {...reveal(1)} className="self-start rounded-2xl rounded-bl-md bg-white px-4 py-3 text-sm font-semibold text-[#051647] shadow-lg">Tem esse modelo na loja?</motion.p>
      <motion.p {...reveal(3)} className="self-end rounded-2xl rounded-br-md bg-[#C4D600] px-4 py-3 text-sm font-semibold text-[#051647] shadow-lg">Tem sim! Qual a sua cidade?</motion.p>
      <motion.div {...reveal(5)} className="mt-1 inline-flex items-center gap-2 self-center rounded-full bg-[#F7915E] px-3 py-1.5 text-xs font-bold text-[#051647]"><Clock3 className="h-4 w-4" />Aguardando a Meta</motion.div>
    </div>
  );
}

function CommentsArt() {
  const reveal = useReveal();
  return (
    <div className="w-full max-w-[17rem] space-y-3">
      <motion.div {...reveal(0)} className="rounded-2xl bg-white p-4 shadow-lg">
        <div className="flex items-start gap-3">
          <span className="h-9 w-9 shrink-0 rounded-full bg-[#F7915E]" />
          <span className="min-w-0"><span className="block h-2 w-20 rounded-full bg-slate-300" /><span className="mt-2 block text-sm font-semibold text-[#051647]">Lindo! Qual o preço?</span></span>
        </div>
      </motion.div>
      <motion.div {...reveal(2)} className="ml-8 flex items-center gap-2 rounded-2xl bg-[#C4D600] px-4 py-3 text-sm font-bold text-[#051647] shadow-lg"><MessageSquareReply className="h-4 w-4 shrink-0" />Resposta publicada<Check className="ml-auto h-4 w-4" /></motion.div>
      <motion.div {...reveal(4)} className="ml-8 flex items-center gap-2 rounded-2xl bg-white/10 px-4 py-3 text-sm font-semibold text-white"><EyeOff className="h-4 w-4 shrink-0" />Ocultar comentário</motion.div>
    </div>
  );
}

function PostsArt() {
  const reveal = useReveal();
  const tiles = ["bg-white/20", "bg-[#C4D600]", "bg-[#F7915E]", "bg-white", "bg-white/20", "bg-[#C4D600]"];
  return (
    <div className="w-full max-w-[15rem]">
      <div className="mb-3 flex gap-2.5">
        {[0, 1, 2, 3].map((index) => <motion.span key={index} {...reveal(index, { scale: 0.6 })} className="h-11 w-11 rounded-full border-[3px] border-[#C4D600] bg-white/20" />)}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {tiles.map((tile, index) => <motion.span key={index} {...reveal(index + 2)} className={`h-16 rounded-xl md:h-20 ${tile}`} />)}
      </div>
      <motion.div {...reveal(9)} className="mt-3 flex items-center justify-center gap-4 rounded-xl bg-white px-3 py-2 text-xs font-bold text-[#051647]"><span className="inline-flex items-center gap-1.5"><Heart className="h-4 w-4 text-[#F7915E]" />Curtidas</span><span className="inline-flex items-center gap-1.5"><MessageCircle className="h-4 w-4 text-[#002187]" />Comentários</span></motion.div>
    </div>
  );
}

function GapsArt() {
  const reveal = useReveal();
  const rows = [{ label: "Problema", icon: TriangleAlert, tone: "bg-[#F7915E]" }, { label: "Solução", icon: Lightbulb, tone: "bg-[#C4D600]" }];
  return (
    <div className="w-full max-w-[17rem] space-y-3">
      <motion.div {...reveal(0)} className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-[#051647]"><Store className="h-4 w-4 text-[#002187]" />Cada loja</motion.div>
      {rows.map(({ label, icon: Icon, tone }, index) => (
        <motion.div key={label} {...reveal(index * 2 + 1)} className="flex items-center gap-3 rounded-2xl bg-white/10 p-3">
          <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl text-[#051647] ${tone}`}><Icon className="h-5 w-5" /></span>
          <span className="space-y-2"><span className="block text-sm font-bold text-white">{label}</span><span className="block h-1.5 w-32 rounded-full bg-white/30" /></span>
        </motion.div>
      ))}
    </div>
  );
}

const ART: Record<ReleaseArt, () => React.ReactNode> = { busca: SearchArt, agenda: AgendaArt, audio: AudioArt, indicacao: ReferralArt, vendas: SalesArt, directs: DirectsArt, comentarios: CommentsArt, posts: PostsArt, gaps: GapsArt };

/** Ilustração animada (decorativa) de cada novidade. */
export function ReleaseArtwork({ art }: { art: ReleaseArt }) {
  const Art = ART[art];
  return <div aria-hidden="true" className="flex h-full w-full items-center justify-center"><Art /></div>;
}
