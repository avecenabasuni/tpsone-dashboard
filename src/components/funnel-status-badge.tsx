import { FUNNEL_STATUS_LABELS, type FunnelStatus } from "@shared/funnel-status";
import { TENANT_DIVISION_LABELS } from "@shared/tenant";
import type { ProjectView } from "@shared/types";
import { Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

// Kelas ditulis lengkap supaya Tailwind menyertakannya di build. Warna sama
// dengan grup stage (stage-chip.tsx); Dropped netral.
const STATUS_CLASS: Record<FunnelStatus, string> = {
  above_funnel:
    "border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200",
  in_funnel:
    "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
  commit:
    "border-purple-300 bg-purple-50 text-purple-800 dark:border-purple-800 dark:bg-purple-950 dark:text-purple-200",
  won: "border-green-300 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-200",
  lost: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200",
  dropped: "border-border bg-muted text-muted-foreground",
};

/** Status funnel bersama TPS ↔ PS (Above funnel, In funnel, Commit, Won, Lost, Dropped). */
export function FunnelStatusBadge({
  status,
  className,
}: {
  status: FunnelStatus;
  className?: string;
}) {
  return (
    <Badge
      variant="outline"
      className={cn("font-medium", STATUS_CLASS[status], className)}
    >
      {FUNNEL_STATUS_LABELS[status]}
    </Badge>
  );
}

/**
 * Penanda deal bersama: semua divisi yang ikut, divisi asal lebih dulu.
 * Owner tiap divisi tampil di kartu "Deal bersama" di detail project (title
 * hanya pelengkap). Kosong bila deal hanya dipegang satu divisi.
 */
export function SharedDealBadge({
  project,
  className,
}: {
  project: Pick<ProjectView, "divisions">;
  className?: string;
}) {
  if (project.divisions.length < 2) return null;
  const others = project.divisions.filter((division) => !division.is_origin);
  const origin = project.divisions.find((division) => division.is_origin);
  const label = [origin, ...others]
    .filter((division) => division !== undefined)
    .map((division) => TENANT_DIVISION_LABELS[division.division])
    .join(" + ");
  return (
    <Badge
      variant="outline"
      className={cn("gap-1 font-normal", className)}
      title={project.divisions
        .map(
          (division) => `${division.tenant.name}: ${division.owner.short_name}`,
        )
        .join(", ")}
    >
      <Users aria-hidden="true" />
      Bersama {label}
    </Badge>
  );
}
