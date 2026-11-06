import { POC_RESULT_LABELS, type PocResult } from "@shared/schemas/project";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

// Warna sama dengan chip Close Won (hijau) dan Close Lost (merah) di
// `stage-chip.tsx`. Kelas ditulis lengkap supaya Tailwind menyertakannya.
const RESULT_CLASS: Record<PocResult, string> = {
  success:
    "border-green-300 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-200",
  failed:
    "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200",
};

/** Badge status POC: hijau untuk Success, merah untuk Failed, "—" jika kosong. */
export function PocResultBadge({ result }: { result: PocResult | null }) {
  if (result === null) {
    return <span className="text-muted-foreground">—</span>;
  }
  return (
    <Badge
      variant="outline"
      className={cn("font-normal", RESULT_CLASS[result])}
    >
      {POC_RESULT_LABELS[result]}
    </Badge>
  );
}
