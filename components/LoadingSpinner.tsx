interface LoadingSpinnerProps {
  label: string;
  size?: number;
  fullScreen?: boolean;
  className?: string;
}

/** Carregamentos do kit Avodah: arco girando no conteúdo e splash com a marca na tela cheia. */
export function LoadingSpinner({
  label,
  size = 44,
  fullScreen = false,
  className = "",
}: LoadingSpinnerProps) {
  if (fullScreen) {
    return (
      <div
        role="status"
        aria-label={label}
        className={`relative grid min-h-dvh place-items-center overflow-hidden bg-av-canvas ${className}`}
      >
        <div
          aria-hidden="true"
          className="av-breathe absolute h-[520px] w-[520px] rounded-full"
          style={{ background: "radial-gradient(circle, color-mix(in srgb, var(--av-acento) 16%, transparent), transparent 65%)" }}
        />
        <div className="relative grid justify-items-center gap-5">
          <span className="av-breathe block h-16 w-[200px] bg-[url(/brand/avodah-logo-escura.png)] bg-contain bg-center bg-no-repeat dark:bg-[url(/brand/avodah-logo.png)]" />
          <div className="av-prog w-[220px]"><i /></div>
          <span className="av-eyebrow !text-av-muted">{label}</span>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-label={label}
      className={`flex items-center gap-3 py-2 text-xs font-medium text-av-muted ${className}`}
    >
      <svg className="av-arc shrink-0" width={size} height={size} viewBox="0 0 44 44" aria-hidden="true">
        <circle className="tr" cx="22" cy="22" r="18" />
        <circle className="hd" cx="22" cy="22" r="18" />
      </svg>
      <span>{label}</span>
    </div>
  );
}
