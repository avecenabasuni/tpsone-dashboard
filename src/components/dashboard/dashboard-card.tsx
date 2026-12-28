import type { ReactNode } from "react";
import { ReportCardHeader } from "@/components/report-card-header";
import { Card, CardContent } from "@/components/ui/card";

/** Kartu isi dashboard: judul, isi, dan teks kosong bila belum ada data. */
export function DashboardCard({
  title,
  subtitle,
  actions,
  empty,
  footer,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  /** Teks pengganti isi bila belum ada data. */
  empty?: string | false;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="min-w-0 gap-4 [--panel-space:1rem] @min-[900px]/dashboard:[--panel-space:1.75rem]">
      <ReportCardHeader title={title} subtitle={subtitle} actions={actions} />
      <CardContent className="flex flex-1 flex-col gap-3 px-(--panel-space)">
        {empty ? (
          <p className="rounded-xl bg-raised px-4 py-6 text-center text-muted-foreground text-sm">
            {empty}
          </p>
        ) : (
          children
        )}
        {footer ? <div className="px-2 text-sm">{footer}</div> : null}
      </CardContent>
    </Card>
  );
}

export const CARD_LINK =
  "font-medium underline decoration-border underline-offset-4 hover:decoration-current";
