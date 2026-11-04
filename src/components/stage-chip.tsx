import { type StageColor, type StageKey, stageOf } from "@shared/stages";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

// Kelas ditulis lengkap supaya Tailwind menyertakannya di build.
const COLOR_CLASS: Record<StageColor, string> = {
  blue: "border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200",
  amber:
    "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
  orange:
    "border-orange-300 bg-orange-50 text-orange-900 dark:border-orange-800 dark:bg-orange-950 dark:text-orange-200",
  purple:
    "border-purple-300 bg-purple-50 text-purple-800 dark:border-purple-800 dark:bg-purple-950 dark:text-purple-200",
  green:
    "border-green-300 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-200",
  red: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200",
};

/** Chip stage berwarna sesuai tabel warna di design.md. Kosong jika belum ada stage. */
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
  return (
    <Badge
      variant="outline"
      className={cn("font-normal", COLOR_CLASS[definition.color], className)}
    >
      {definition.label}
    </Badge>
  );
}
