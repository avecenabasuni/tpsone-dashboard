import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Panel gelap di puncak dashboard (gaya hybrid): angka utama, tren, dan
 * insight. Konten detail di bawahnya tetap di permukaan terang.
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
    <section
      aria-label={label}
      className={cn(
        "deck-surface motion-enter relative isolate overflow-hidden rounded-[28px] p-5 sm:p-7 lg:p-8",
        className,
      )}
    >
      {children}
    </section>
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

/** Kotak kaca di atas deck (insight, ringkasan divisi). */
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
        "rounded-2xl border border-deck-line bg-white/[0.04] p-5 backdrop-blur-sm",
        className,
      )}
    >
      {children}
    </div>
  );
}
