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
    <div className="flex min-w-0 flex-col gap-3 rounded-xl bg-card p-5">
      <span className="text-[13px] text-muted-foreground leading-tight">
        {label}
      </span>
      <span className="truncate font-light text-[28px] tabular-nums leading-none tracking-tight">
        {value}
      </span>
      <span className="text-muted-foreground text-xs">{note}</span>
    </div>
  );
}
