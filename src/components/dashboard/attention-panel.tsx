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
    <Card className="min-w-0 gap-3 p-4 [&_[data-slot=button]:not(.h-auto)]:min-h-10 @min-[900px]/dashboard:px-6 @min-[900px]/dashboard:py-5">
      <div className="grid gap-2 @min-[900px]/dashboard:grid-cols-[minmax(0,1fr)_auto] @min-[900px]/dashboard:items-center @min-[900px]/dashboard:gap-x-6">
        <h2 className="text-lg font-semibold tracking-tight">
          {current
            ? "Tindak Lanjut Saat Ini"
            : items
              ? "Tindak Lanjut"
              : "Saran Tindak Lanjut"}
        </h2>
        {actions && (
          <div className="row-start-3 @min-[900px]/dashboard:col-start-2 @min-[900px]/dashboard:row-start-1 @min-[900px]/dashboard:row-span-2">
            {actions}
          </div>
        )}
        {!items ? null : open.length === 0 ? (
          <p className="flex items-center gap-2 pb-1 text-muted-foreground text-sm">
            <CircleCheck className="size-4 text-positive" aria-hidden="true" />
            Tidak ada tindakan tertunda.
          </p>
        ) : (
          <ul
            className={cn(
              "grid grid-cols-1 gap-x-4 gap-y-1",
              open.length > 1 && "@xl/dashboard:grid-cols-2",
              open.length > 2 && "@min-[1000px]/dashboard:grid-cols-3",
            )}
          >
            {open.map(({ label, count, detail, link, urgency }) => (
              <li key={label}>
                <Link
                  to={link.to}
                  search={link.search ?? {}}
                  className="-mx-1.5 flex h-full min-h-11 items-center gap-2 rounded-lg p-1.5 outline-none transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-2.5 shrink-0 rounded-full",
                      urgency === "overdue"
                        ? "bg-destructive"
                        : urgency === "warning"
                          ? "bg-warning"
                          : "bg-[var(--viz-in)]",
                    )}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">
                      {label}{" "}
                      <span className="ml-1 tabular-nums text-primary">
                        {count}
                      </span>
                    </span>
                    {detail ? (
                      <span className="block text-muted-foreground text-xs [overflow-wrap:anywhere]">
                        {detail}
                      </span>
                    ) : null}
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    className="size-4 shrink-0 text-primary"
                  />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      {children}
    </Card>
  );
}
