import { KPI_STATUS_LABELS, type KpiStatus } from "@shared/kpi";
import {
  CalendarClock,
  CircleCheck,
  type LucideIcon,
  TrendingUp,
  TriangleAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const STYLE: Record<KpiStatus, { icon: LucideIcon; className: string }> = {
  achieved: {
    icon: CircleCheck,
    className: "border-positive/30 bg-positive/8 text-positive",
  },
  on_track: {
    icon: TrendingUp,
    className: "border-activity/30 bg-activity/8 text-activity",
  },
  behind: {
    icon: TriangleAlert,
    className: "border-warning/30 bg-warning/8 text-warning",
  },
  upcoming: { icon: CalendarClock, className: "text-muted-foreground" },
};

export function KpiStatusBadge({ status }: { status: KpiStatus }) {
  const { icon: Icon, className } = STYLE[status];
  return (
    <Badge variant="outline" className={cn("font-normal", className)}>
      <Icon aria-hidden="true" />
      {KPI_STATUS_LABELS[status]}
    </Badge>
  );
}
