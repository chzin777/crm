import { Megaphone } from "lucide-react";

export function CampaignBadge({ name, className = "" }: { name: string; className?: string }) {
  return (
    <span title={`Respondeu à campanha: ${name}`} className={`inline-flex max-w-full items-center gap-1 rounded-md border border-av-lime bg-av-lime/20 px-2 py-0.5 text-xs font-medium text-av-ink dark:bg-av-acento/10 dark:text-av-acento ${className}`}>
      <Megaphone className="h-3 w-3 shrink-0" />
      <span className="truncate">{name}</span>
    </span>
  );
}
