import type { ReactNode } from "react";

/** Satu angka ringkasan di atas tabel Hoshin Plan. */
export function StatTile({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note: ReactNode;
}) {
  return (
    <div className="row-span-3 grid min-w-0 grid-rows-subgrid gap-y-1.5">
      <span className="text-sm text-muted-foreground leading-tight">
        {label}
      </span>
      <span className="break-words font-medium text-2xl tabular-nums leading-tight tracking-tight sm:text-[28px]">
        {value}
      </span>
      {note ? (
        <span className="text-muted-foreground text-xs">{note}</span>
      ) : null}
    </div>
  );
}

export function PlanSummary({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-5 rounded-xl glass-panel bg-card p-4 sm:p-5 lg:grid-cols-4 lg:gap-6 lg:px-6">
      {children}
    </div>
  );
}
