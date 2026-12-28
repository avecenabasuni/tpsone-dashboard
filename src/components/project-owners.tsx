import { dealParticipant } from "@shared/project-owners";
import { TENANT_DIVISIONS } from "@shared/tenant";
import type { ProjectView } from "@shared/types";
import { PIC_LABELS } from "@/lib/project-labels";
import { cn } from "@/lib/utils";

export function ProjectOwners({
  project,
  stacked = false,
  card = false,
  showTenant = false,
}: {
  project: ProjectView;
  stacked?: boolean;
  card?: boolean;
  showTenant?: boolean;
}) {
  return (
    <span
      className={cn(
        "flex min-w-0 gap-x-3 text-xs",
        card
          ? "grid grid-cols-2"
          : stacked
            ? "flex-col gap-1"
            : "flex-wrap gap-y-1",
      )}
    >
      {TENANT_DIVISIONS.map((role) => {
        const participant = dealParticipant(project, role);
        const { owner, tenant } = participant ?? {};
        return (
          <span
            key={role}
            className={
              card
                ? "grid min-w-0 content-start gap-0.5"
                : "flex min-w-0 items-baseline gap-1.5"
            }
            title={
              owner
                ? `${PIC_LABELS[role]}: ${owner.full_name} (${tenant?.name})`
                : `${PIC_LABELS[role]}: Belum ditugaskan`
            }
          >
            <span
              className={cn(
                "shrink-0 whitespace-nowrap text-muted-foreground",
                stacked && "min-w-7",
              )}
            >
              {role.toUpperCase()}
            </span>
            <span
              className={cn(
                "font-medium text-foreground",
                card ? "text-sm" : "truncate",
              )}
            >
              {owner?.short_name ?? "Belum ditugaskan"}
            </span>
            {card && showTenant && tenant && (
              <span className="text-muted-foreground">{tenant.name}</span>
            )}
          </span>
        );
      })}
    </span>
  );
}
