import { type CSSProperties, useEffect, useState } from "react";

/**
 * Garis skor Win Rate di tepi bawah deck: pita spektrum dengan penanda di
 * posisi nilai (0–100%). Warna pita dekorasi; nilainya selalu ditulis.
 * Nilai null: penanda disembunyikan dan teks menjelaskan.
 */
export function ScoreBar({
  value,
  label,
}: {
  /** 0 sampai 1, atau null bila belum ada Close Won/Lost. */
  value: number | null;
  label: string;
}) {
  const percent = value === null ? 0 : Math.round(value * 100);
  // Penanda mulai dari 0 lalu bergeser ke nilainya (transisi CSS, mati di reduced motion).
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(percent));
    return () => cancelAnimationFrame(frame);
  }, [percent]);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between text-deck-muted text-xs">
        <span>{label}</span>
        <span className="tabular-nums">
          {value === null ? "Belum ada deal selesai" : `${percent}%`}
        </span>
      </div>
      {/* Visual saja: nilai sudah tertulis di baris atas. */}
      <div aria-hidden="true" className="relative h-1.5">
        <div className="spectrum absolute inset-0 rounded-full" />
        {value === null ? null : (
          <div
            className="deck-marker absolute inset-0"
            style={{ transform: `translateX(${shown}%)` } as CSSProperties}
          >
            <span className="-top-1.5 -translate-x-1/2 absolute left-0 h-4.5 w-1 rounded-full bg-deck-foreground shadow-[0_0_0_3px_var(--score-halo,var(--deck))]" />
          </div>
        )}
      </div>
    </div>
  );
}
