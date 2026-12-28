// Hal yang perlu ditindaklanjuti, dihitung dari pengecualian saja. Baris tanpa
// isi tidak ditampilkan.
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, CircleCheck, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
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
    <Card className="min-w-0 gap-3 p-4 [&_[data-slot=button]:not(.h-auto)]:min-h-10 @min-[900px]/dashboard:px-7 @min-[900px]/dashboard:py-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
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
        <p className="flex items-center gap-2 px-2 pb-1 text-muted-foreground text-sm">
          <CircleCheck className="size-4 text-positive" aria-hidden="true" />
          Tidak ada tindakan tertunda.
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-2 @xl/dashboard:grid-cols-2 @4xl/dashboard:grid-cols-3">
          {open.map(({ label, count, detail, icon: Icon, link, urgency }) => (
            <li key={label}>
              <Link
                to={link.to}
                search={link.search ?? {}}
                className="flex h-full items-center gap-3 rounded-lg p-2 outline-none transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <Icon
                  className={
                    urgency === "overdue"
                      ? "size-5 shrink-0 text-destructive"
                      : urgency === "warning"
                        ? "size-5 shrink-0 text-warning"
                        : "size-5 shrink-0 text-muted-foreground"
                  }
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{label}</span>
                  {detail ? (
                    <span className="block text-muted-foreground text-xs [overflow-wrap:anywhere]">
                      {detail}
                    </span>
                  ) : null}
                </span>
                <span className="font-medium text-xl tabular-nums">
                  {count}
                </span>
                <ArrowUpRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-primary"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {children}
    </Card>
  );
}
