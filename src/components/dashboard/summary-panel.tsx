import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Satu permukaan kaca di desktop, dua kartu saat kontainer menyempit. */
export function SummaryPanel({
  label,
  id,
  className,
  children,
  chart,
}: {
  label: string;
  id?: string;
  className?: string;
  children: ReactNode;
  chart: ReactNode;
}) {
  return (
    <section
      id={id}
      data-summary-panel=""
      aria-label={label}
      className={cn(
        "grid min-w-0 gap-4 @min-[900px]/dashboard:grid-cols-[39%_61%] @min-[900px]/dashboard:gap-0 @min-[900px]/dashboard:glass-card",
        className,
      )}
    >
      <div className="flex min-w-0 flex-col justify-center p-4 @max-[900px]/dashboard:glass-card @min-[900px]/dashboard:p-6">
        {children}
      </div>
      <div className="grid min-w-0 p-4 @max-[900px]/dashboard:glass-card @min-[900px]/dashboard:my-6 @min-[900px]/dashboard:px-6 @min-[900px]/dashboard:py-0">
        {chart}
      </div>
    </section>
  );
}
