import type { ReactNode } from "react";
// Batang mendatar berperingkat, satu warna. Nama dan nilai tertulis di setiap
// baris. Garis tegak = target, batang pudar = forecast di atas pencapaian.
import "../dashboard/data-motion.css";
import { cn } from "@/lib/utils";

export type BarItem = {
  key: string;
  icon?: ReactNode;
  renderRow?: (content: ReactNode, className: string) => ReactNode;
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
  compact = false,
  highlight,
}: {
  items: readonly BarItem[];
  /** Nama grafik untuk pembaca layar. */
  label: string;
  selected?: string;
  onSelect?: (key: string) => void;
  className?: string;
  compact?: boolean;
  highlight?: string;
}) {
  const max = Math.max(
    1,
    ...items.map((item) =>
      Math.max(item.value + (item.forecast ?? 0), item.target ?? 0),
    ),
  );
  const width = (value: number) => `${(value / max) * 100}%`;
  return (
    <ol
      aria-label={label}
      className={cn(
        "flex flex-col gap-1",
        compact && "@container/bars gap-0",
        className,
      )}
    >
      {items.map((item) => {
        const content = (
          <>
            <span
              className={
                compact
                  ? "contents"
                  : "flex flex-col gap-0.5 text-sm min-[390px]:flex-row min-[390px]:items-baseline min-[390px]:justify-between min-[390px]:gap-3"
              }
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {item.icon}
                {item.label}
                {item.note ? (
                  <span className="text-muted-foreground text-xs">
                    {" "}
                    ({item.note})
                  </span>
                ) : null}
              </span>
              <span
                className={cn(
                  "shrink-0 tabular-nums",
                  compact &&
                    "text-right font-semibold @min-[265px]/bars:order-last",
                )}
              >
                {item.text}
              </span>
            </span>
            <span
              aria-hidden="true"
              className={cn(
                "relative block h-2",
                compact && "col-span-2 @min-[265px]/bars:col-span-1",
              )}
            >
              <span
                className={cn(
                  "absolute inset-0 overflow-hidden bg-muted",
                  compact && "rounded-full",
                )}
              >
                <span className="flex h-full">
                  <span
                    className={cn(
                      "data-bar h-full rounded-r bg-[var(--viz-seq)]",
                      compact && "rounded-full bg-[var(--viz-in)]",
                      compact && item.key === highlight && "bg-activity",
                    )}
                    style={{ width: width(item.value) }}
                  />
                  {item.forecast ? (
                    <span
                      className="data-bar h-full rounded-r bg-[var(--viz-seq)] opacity-35"
                      style={{ width: width(item.forecast) }}
                    />
                  ) : null}
                </span>
              </span>
              {item.target ? (
                <span
                  className="data-marker -top-1 -translate-x-1/2 absolute h-4 w-0.5 rounded-sm bg-foreground"
                  style={{ left: width(item.target) }}
                />
              ) : null}
            </span>
          </>
        );
        const row = compact
          ? "grid w-full min-h-10 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-1.5 text-left text-xs @min-[265px]/bars:grid-cols-[minmax(0,32%)_1fr_minmax(4rem,auto)] @min-[440px]/bars:gap-x-5 @min-[440px]/bars:text-sm"
          : "flex w-full flex-col gap-1.5 px-2 py-1.5 text-left";
        return (
          <li key={item.key}>
            {item.renderRow ? (
              item.renderRow(content, cn(row, "radar-action-row px-2"))
            ) : onSelect ? (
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
