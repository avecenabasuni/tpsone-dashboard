import { EXPIRY_LABELS, type ExpiryStatus } from "@shared/expiry";
import { Badge } from "@/components/ui/badge";

/**
 * Badge status expiry. Tanpa badge jika expiry kosong (status `null`).
 * "Expired" memakai warna merah, "Segera expired" kuning, dan "Berlaku" netral.
 */
export function ExpiryBadge({ status }: { status: ExpiryStatus | null }) {
  if (status === null) {
    return null;
  }
  if (status === "expired") {
    return (
      <Badge
        variant="outline"
        className="border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
      >
        {EXPIRY_LABELS.expired}
      </Badge>
    );
  }
  if (status === "expiring") {
    return (
      <Badge
        variant="outline"
        className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
      >
        {EXPIRY_LABELS.expiring}
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="bg-raised">
      {EXPIRY_LABELS.valid}
    </Badge>
  );
}
