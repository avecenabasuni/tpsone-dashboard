import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export function FilterChip({
  label,
  value,
  color,
  onRemove,
}: {
  label: string;
  value: string;
  color?: string;
  onRemove: () => void;
}) {
  return (
    <button
      type="button"
      data-slot="filter-chip"
      aria-label={`Hapus filter ${label}: ${value}`}
      onClick={onRemove}
      className="inline-flex min-h-11 lg:min-h-7 max-w-[min(100%,16rem)] items-center gap-1.5 rounded-sm bg-raised pr-2 pl-3 text-xs outline-none transition-colors hover:bg-raised/70 focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <span className="shrink-0 text-muted-foreground">{label}:</span>
      <span className={cn("truncate font-medium", color)}>{value}</span>
      <X className="size-3 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  );
}
