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
    <div className="motion-enter">
      <section
        aria-label={label}
        className={cn(
          "deck-surface relative isolate overflow-hidden rounded-2xl p-3 pb-4 @xl/dashboard:p-5 @3xl/dashboard:p-6",
          className,
        )}
      >
        {children}
        <span
          aria-hidden="true"
          className="spectrum motion-grow-x absolute inset-x-0 bottom-0 h-1 origin-left [--enter-delay:200ms]"
        />
      </section>
    </div>
  );
}
