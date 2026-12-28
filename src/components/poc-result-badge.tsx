import { POC_RESULT_LABELS, type PocResult } from "@shared/schemas/project";
import { Badge } from "@/components/ui/badge";
import { funnelColors } from "@/lib/status-colors";
import { cn } from "@/lib/utils";

/** Badge status POC: hijau untuk Success, merah untuk Failed, "—" jika kosong. */
export function PocResultBadge({ result }: { result: PocResult | null }) {
  if (result === null) {
    return <span className="text-muted-foreground">—</span>;
  }
  return (
    <Badge
      variant="outline"
      className={cn(
        "font-normal",
        result === "success" ? funnelColors.won : funnelColors.lost,
      )}
    >
      {POC_RESULT_LABELS[result]}
    </Badge>
  );
}
