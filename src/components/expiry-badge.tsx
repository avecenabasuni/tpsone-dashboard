import { EXPIRY_LABELS, type ExpiryStatus } from "@shared/expiry";
import { Badge } from "@/components/ui/badge";

/**
 * Badge status expiry. Tanpa badge jika expiry kosong (status `null`).
 * Sorot hanya masa berlaku yang perlu diperhatikan.
 */
export function ExpiryBadge({ status }: { status: ExpiryStatus | null }) {
  if (status === null) {
    return null;
  }
  if (status === "expired") {
    return (
      <Badge
        variant="outline"
        className="border-destructive/30 bg-destructive/8 text-destructive"
      >
        {EXPIRY_LABELS.expired}
      </Badge>
    );
  }
  if (status === "expiring") {
    return (
      <Badge
        variant="outline"
        className="border-warning/30 bg-warning/8 text-warning"
      >
        {EXPIRY_LABELS.expiring}
      </Badge>
    );
  }
  return <span className="sr-only">{EXPIRY_LABELS.valid}</span>;
}
