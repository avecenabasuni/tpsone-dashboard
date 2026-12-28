import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Permukaan utama untuk angka dashboard. */
export function Deck({
  children,
  className,
  label,
}: {
  children: ReactNode;
  className?: string;
  /** Nama region untuk pembaca layar. */
  label: string;
}) {
  return (
    <section
      aria-label={label}
      className={cn(
        "glass-card min-w-0 p-4 @min-[900px]/dashboard:p-6",
        className,
      )}
    >
      {children}
    </section>
  );
}
