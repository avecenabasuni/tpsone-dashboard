import type { ReactNode } from "react";
import { ReportCardHeader } from "@/components/report-card-header";
import { Card, CardContent } from "@/components/ui/card";

/** Kartu isi dashboard: judul, isi, dan teks kosong bila belum ada data. */
export function DashboardCard({
  title,
  subtitle,
  info,
  actions,
  empty,
  footer,
  children,
}: {
  title: string;
  subtitle?: string;
  info?: string;
  actions?: ReactNode;
  /** Teks pengganti isi bila belum ada data. */
  empty?: string | false;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="min-w-0 gap-4 [--panel-space:1rem] @min-[900px]/dashboard:[--panel-space:1.5rem]">
      <ReportCardHeader
        title={title}
        subtitle={subtitle}
        info={info}
        actions={actions}
      />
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

/** Gunakan jumlah baris yang benar-benar tampil setelah pembatasan daftar. */
export function dashboardPair(left = 0, right = 0) {
  const difference = Math.abs(left - right);
  const stack =
    difference >= 4 || (Math.min(left, right) === 0 && difference >= 2);
  return stack
    ? "grid min-w-0 grid-cols-1 gap-4 @min-[900px]/dashboard:gap-6"
    : "grid min-w-0 grid-cols-1 gap-4 @min-[900px]/dashboard:gap-6 @min-[900px]/dashboard:grid-cols-2";
}
