import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { FlowLines } from "./flow-lines";

/**
 * Panel utama di puncak dashboard: angka utama, tren, dan insight. Garis
 * aliran safir statis di belakang konten, pita spektrum di tepi bawah memendar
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
        <FlowLines />
        {children}
        <span
          aria-hidden="true"
          className="spectrum motion-grow-x absolute inset-x-0 bottom-0 h-1.5 origin-left [--enter-delay:200ms]"
        />
      </section>
    </div>
  );
}

/** Angka pendukung di deck: label kecil, nilai, dan keterangan opsional. */
export function DeckStat({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-deck-muted text-xs">{label}</span>
      <span className="truncate font-light text-2xl tabular-nums tracking-tight sm:text-[28px]">
        {value}
      </span>
      {hint ? <span className="text-deck-muted text-xs">{hint}</span> : null}
    </div>
  );
}

/** Kotak kaca di atas deck (insight). */
export function DeckPanel({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-deck-line bg-deck-tint p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] backdrop-blur-sm",
        className,
      )}
    >
      {children}
    </div>
  );
}
