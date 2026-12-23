// Batang mendatar berperingkat, satu warna. Nama dan nilai tertulis di setiap
// baris. Garis tegak = target, batang pudar = forecast di atas pencapaian.
import { cn } from "@/lib/utils";

export type BarItem = {
  key: string;
  label: string;
  value: number;
  /** Nilai yang ditulis di kanan. */
  text: string;
  /** Keterangan kecil di samping nama, misalnya "4 deal". */
  note?: string;
  forecast?: number;
  target?: number;
};

export function BarList({
  items,
  label,
  selected,
  onSelect,
  className,
}: {
  items: readonly BarItem[];
  /** Nama grafik untuk pembaca layar. */
  label: string;
  selected?: string;
  onSelect?: (key: string) => void;
  className?: string;
}) {
  const max = Math.max(
    1,
    ...items.map((item) =>
      Math.max(item.value + (item.forecast ?? 0), item.target ?? 0),
    ),
  );
  const width = (value: number) => `${(value / max) * 100}%`;
  return (
    <ol aria-label={label} className={cn("flex flex-col gap-1", className)}>
      {items.map((item, index) => {
        const content = (
          <>
            <span className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">
                {item.label}
                {item.note ? (
                  <span className="text-muted-foreground text-xs">
                    {" "}
                    · {item.note}
                  </span>
                ) : null}
              </span>
              <span className="shrink-0 tabular-nums">{item.text}</span>
            </span>
            <span aria-hidden="true" className="relative block h-2">
              <span className="absolute inset-0 overflow-hidden rounded bg-muted">
                <span
                  className="motion-grow-x flex h-full"
                  style={{ ["--enter-delay" as string]: `${index * 40}ms` }}
                >
                  <span
                    className="h-full rounded-r bg-[var(--viz-seq)]"
                    style={{ width: width(item.value) }}
                  />
                  {item.forecast ? (
                    <span
                      className="h-full rounded-r bg-[var(--viz-seq)] opacity-35"
                      style={{ width: width(item.forecast) }}
                    />
                  ) : null}
                </span>
              </span>
              {item.target ? (
                <span
                  className="-top-1 -translate-x-1/2 absolute h-4 w-0.5 rounded-sm bg-foreground"
                  style={{ left: width(item.target) }}
                />
              ) : null}
            </span>
          </>
        );
        const row = "flex w-full flex-col gap-1.5 px-2 py-1.5 text-left";
        return (
          <li key={item.key}>
            {onSelect ? (
              <button
                type="button"
                aria-pressed={selected === item.key}
                onClick={() => onSelect(item.key)}
                className={cn(
                  row,
                  "rounded-lg outline-none transition-colors hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-pressed:bg-muted aria-pressed:font-medium",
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
    </ol>
  );
}
