// Donut komposisi dengan legenda yang sekaligus menjadi tombol. Angka selalu
// tertulis di legenda, jadi warna hanya membantu dan bukan satu-satunya kunci.
import { formatNumber } from "@shared/format";
import { lazy, Suspense } from "react";
import { cn } from "@/lib/utils";

const DonutRing = lazy(() => import("./donut-ring"));

export type DonutItem<K extends string> = {
  key: K;
  label: string;
  count: number;
  /** Token warna, misalnya `var(--viz-won)`. */
  color: string;
  /** Angka kedua di legenda, misalnya nilai deal. */
  detail?: string;
};

export function DonutChart<K extends string>({
  items,
  label,
  unit,
  selected,
  onSelect,
  summary = false,
}: {
  items: readonly DonutItem<K>[];
  /** Nama grafik untuk pembaca layar. */
  label: string;
  /** Satuan di tengah donut, misalnya "deal". */
  unit: string;
  selected?: K;
  summary?: boolean;
  onSelect?: (key: K) => void;
}) {
  const total = items.reduce((sum, item) => sum + item.count, 0);
  const slices = items.filter((item) => item.count > 0);
  return (
    // Mengikuti lebar kartu, bukan layar: panel AI bisa menyempitkan halaman.
    <div className="@container">
      <div
        className={cn(
          "flex flex-col items-center gap-5",
          summary
            ? "@min-[292px]:flex-row @min-[292px]:gap-3 @min-[460px]:gap-8"
            : "@xs:flex-row",
        )}
      >
        <div
          className={cn(
            "relative shrink-0",
            summary ? "size-[clamp(7rem,38cqi,12.5rem)]" : "size-36",
          )}
        >
          {slices.length > 0 && (
            <Suspense fallback={null}>
              <DonutRing
                slices={slices}
                onSelect={
                  onSelect
                    ? (index) => {
                        const item = slices[index];
                        if (item) onSelect(item.key);
                      }
                    : undefined
                }
              />
            </Suspense>
          )}
          <p className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span
              key={total}
              className={cn(
                "metric-value font-medium text-2xl tabular-nums",
                summary && "@min-[460px]:text-4xl @min-[460px]:font-semibold",
              )}
            >
              {formatNumber(total)}
            </span>
            <span
              className={summary ? "sr-only" : "text-muted-foreground text-xs"}
            >
              {unit}
            </span>
          </p>
        </div>
        <ul aria-label={label} className="flex w-full min-w-0 flex-col">
          {items.map((item) => {
            const content = (
              <>
                <span
                  aria-hidden="true"
                  className={
                    summary
                      ? "size-2.5 shrink-0 rounded-full"
                      : "w-1.5 shrink-0 self-stretch rounded-sm"
                  }
                  style={{ backgroundColor: item.color }}
                />
                <span className="min-w-0 flex-1 text-left">
                  {item.label}
                  {item.detail ? (
                    <span className="block text-muted-foreground text-xs tabular-nums">
                      {item.detail}
                    </span>
                  ) : null}
                </span>
                <span
                  className={cn(
                    "w-7 text-right tabular-nums",
                    summary && "w-auto font-semibold",
                  )}
                >
                  {formatNumber(item.count)}
                </span>
                <span
                  className={
                    summary
                      ? "sr-only"
                      : "w-9 text-right text-muted-foreground tabular-nums"
                  }
                >
                  {total > 0
                    ? `${Math.round((item.count / total) * 100)}%`
                    : "–"}
                </span>
              </>
            );
            const row = cn(
              "flex w-full items-center gap-2 px-2 py-1.5 text-sm",
              summary && "min-h-11 text-xs @min-[460px]:text-sm",
            );
            return (
              <li key={item.key}>
                {onSelect ? (
                  <button
                    type="button"
                    aria-pressed={selected === item.key}
                    onClick={() => onSelect(item.key)}
                    className={cn(
                      row,
                      "rounded-lg outline-none transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-pressed:bg-muted aria-pressed:font-medium",
                    )}
                  >
                    {content}
                  </button>
                ) : (
                  <div className={row}>{content}</div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
