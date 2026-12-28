import type { ReactNode } from "react";

export function FilterField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-muted-foreground text-xs font-semibold">
        {label}
      </span>
      {children}
    </div>
  );
}
