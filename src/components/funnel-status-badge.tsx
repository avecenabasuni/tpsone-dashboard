import { FUNNEL_STATUS_LABELS, type FunnelStatus } from "@shared/funnel-status";
import { TENANT_DIVISION_LABELS } from "@shared/tenant";
import type { ProjectView } from "@shared/types";
import { Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { funnelColors } from "@/lib/status-colors";
import { cn } from "@/lib/utils";

/** Status funnel bersama TPS ↔ PS (Above Funnel, In Funnel, Commit, Won, Lost, Dropped). */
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
      className={cn(
        "font-medium transition-colors duration-(--motion-standard) motion-reduce:transition-none",
        funnelColors[status],
        className,
      )}
    >
      {FUNNEL_STATUS_LABELS[status]}
    </Badge>
  );
}

/**
 * Penanda deal bersama: semua divisi yang ikut, divisi asal lebih dulu.
 * Owner tiap divisi tampil di kartu "Deal Bersama" di detail project (title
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
