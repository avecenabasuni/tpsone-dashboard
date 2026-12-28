import { type StageKey, stageOf } from "@shared/stages";
import { Badge } from "@/components/ui/badge";
import { funnelColors } from "@/lib/status-colors";
import { cn } from "@/lib/utils";

/** Warna stage mengikuti status Funnel. Kosong jika belum ada stage. */
export function StageChip({
  stage,
  className,
}: {
  stage: StageKey | null;
  className?: string;
}) {
  if (stage === null) {
    return <span className="text-muted-foreground">—</span>;
  }
  const definition = stageOf(stage);
  const status =
    definition.group !== "final"
      ? definition.group
      : definition.key === "close_won"
        ? "won"
        : "lost";
  return (
    <Badge
      variant="outline"
      className={cn("font-normal", funnelColors[status], className)}
    >
      {definition.label}
    </Badge>
  );
}
