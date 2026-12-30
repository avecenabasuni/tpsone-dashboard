// Hal yang perlu ditindaklanjuti, dihitung dari pengecualian saja. Baris tanpa
// isi tidak ditampilkan.
import { Link } from "@tanstack/react-router";
import { ChevronRight, CircleCheck, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { DashboardLink } from "./kpi-strip";

export type AttentionItem = {
  urgency?: "warning" | "overdue";
  label: string;
  count: number;
  detail?: string;
  icon: LucideIcon;
  link: DashboardLink;
};

export function AttentionPanel({
  items,
  actions,
  children,
  current,
}: {
  current?: boolean;
  items?: readonly AttentionItem[];
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const open = items?.filter((item) => item.count > 0) ?? [];
  return (
    <Card className="@container/attention min-w-0 gap-2 p-4 [&_[data-slot=button]:not(.h-auto)]:min-h-10 @min-[900px]/dashboard:px-6 @min-[900px]/dashboard:py-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg font-semibold tracking-tight">
          {current
            ? "Tindak Lanjut Saat Ini"
            : items
              ? "Tindak Lanjut"
              : "Saran Tindak Lanjut"}
        </h2>
        {actions}
      </div>
      {!items ? null : open.length === 0 ? (
        <p className="flex items-center gap-2 pb-1 text-muted-foreground text-sm">
          <CircleCheck className="size-4 text-positive" aria-hidden="true" />
          Tidak ada tindakan tertunda.
        </p>
      ) : (
        <ul
          className={cn(
            "grid grid-cols-1 gap-x-8 gap-y-1",
            open.length === 2 && "@min-[36rem]/attention:grid-cols-2",
            open.length === 3 && "@min-[54rem]/attention:grid-cols-3",
            open.length > 3 && "@min-[36rem]/attention:grid-cols-2",
          )}
        >
          {open.map(({ label, count, detail, link, urgency, icon: Icon }) => (
            <li key={label} className="min-w-0">
              <Link
                to={link.to}
                search={link.search ?? {}}
                className="radar-action-row -mx-2 grid h-full grid-cols-[auto_minmax(0,1fr)_auto_auto] items-start gap-x-2 gap-y-1 px-2 py-2 text-sm"
              >
                <Icon
                  aria-hidden
                  className={cn(
                    "mt-0.5 size-4.5",
                    urgency === "overdue"
                      ? "text-destructive"
                      : urgency === "warning"
                        ? "text-warning"
                        : "text-primary",
                  )}
                />
                <span className="font-semibold [overflow-wrap:anywhere]">
                  {label}
                </span>
                <span className="font-semibold tabular-nums">{count}</span>
                <ChevronRight
                  aria-hidden
                  className="mt-0.5 size-4 text-muted-foreground"
                />
                {detail && (
                  <span className="col-start-2 col-end-5 text-xs leading-snug text-muted-foreground [overflow-wrap:anywhere]">
                    {detail}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {children}
    </Card>
  );
}
