import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Panel angka utama di puncak dashboard. Pita spektrum di tepi bawah memendar
 * ke kanvas (`.glow-frame`); konten detail di bawahnya memakai kartu biasa.
 */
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
    <div className="glow-frame motion-enter mb-3">
      <section
        aria-label={label}
        className={cn(
          "deck-surface relative isolate overflow-hidden rounded-[28px] p-5 pb-7 sm:p-7 sm:pb-9 lg:p-8 lg:pb-10",
          className,
        )}
      >
        {children}
        <span
          aria-hidden="true"
          className="spectrum motion-grow-x absolute inset-x-0 bottom-0 h-1.5 origin-left [--enter-delay:200ms]"
        />
      </section>
    </div>
  );
}
