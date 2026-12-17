/** Botão principal da tela (um por página): o único verde-limão do topo. */
export const pagePrimaryButton =
  "inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#C4D600] px-4 text-sm font-semibold text-[#051647] shadow-sm transition-colors hover:bg-[#b3c400] disabled:cursor-not-allowed disabled:opacity-50";
/** Demais ações do topo. */
export const pageSecondaryButton =
  "inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

/**
 * Topo padrão de todas as telas: título, explicação curta e ações à direita (o botão principal por último).
 * `media` = ícone ou logo antes do título; `back` = link de voltar; `meta` = linha pequena de situação.
 */
export function PageHeader({ title, description, media, back, meta, children }: { title: string; description?: React.ReactNode; media?: React.ReactNode; back?: React.ReactNode; meta?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-start lg:justify-between lg:gap-6">
      <div className="flex min-w-0 items-center gap-3">
        {media}
        <div className="min-w-0">
          {back}
          <h1 className="break-words text-2xl font-bold tracking-tight text-[#051647] dark:text-white">{title}</h1>
          {description && <p className="mt-1 max-w-3xl break-words text-sm text-slate-500 dark:text-slate-400">{description}</p>}
          {meta && <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{meta}</div>}
        </div>
      </div>
      {children && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 lg:max-w-[65%] lg:shrink-0 lg:justify-end">{children}</div>}
    </header>
  );
}
