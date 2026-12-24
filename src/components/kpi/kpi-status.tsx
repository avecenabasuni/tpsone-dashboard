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
    className: "border-positive/40 text-positive",
  },
  on_track: { icon: TrendingUp, className: "border-chart-1/40" },
  behind: { icon: TriangleAlert, className: "border-warning/40 text-warning" },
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
