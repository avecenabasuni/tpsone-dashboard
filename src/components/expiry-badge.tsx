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
    return <Badge variant="destructive">{EXPIRY_LABELS.expired}</Badge>;
  }
  if (status === "expiring") {
    return (
      <Badge className="bg-amber-500 text-white hover:bg-amber-500/90">
        {EXPIRY_LABELS.expiring}
      </Badge>
    );
  }
  return <Badge variant="secondary">{EXPIRY_LABELS.valid}</Badge>;
}
