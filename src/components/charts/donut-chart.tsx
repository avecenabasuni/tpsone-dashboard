// Donut komposisi dengan legenda yang sekaligus menjadi tombol. Angka selalu
// tertulis di legenda, jadi warna hanya membantu dan bukan satu-satunya kunci.
import { formatNumber } from "@shared/format";
import { Cell, Pie, PieChart } from "recharts";
import { ChartContainer } from "@/components/ui/chart";
import { usePrefersReducedMotion } from "@/hooks/use-reduced-motion";
import { cn } from "@/lib/utils";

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
}: {
  items: readonly DonutItem<K>[];
  /** Nama grafik untuk pembaca layar. */
  label: string;
  /** Satuan di tengah donut, misalnya "deal". */
  unit: string;
  selected?: K;
  onSelect?: (key: K) => void;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const total = items.reduce((sum, item) => sum + item.count, 0);
  const slices = items.filter((item) => item.count > 0);
  return (
    // Mengikuti lebar kartu, bukan layar: panel AI bisa menyempitkan halaman.
    <div className="@container">
      <div className="flex @xs:flex-row flex-col items-center gap-5">
        <div className="relative size-36 shrink-0">
          <ChartContainer config={{}} className="size-full" aria-hidden="true">
            <PieChart accessibilityLayer={false}>
              <Pie
                data={slices}
                dataKey="count"
                nameKey="label"
                innerRadius="68%"
                outerRadius="100%"
                startAngle={90}
                endAngle={-270}
                paddingAngle={slices.length > 1 ? 2 : 0}
                stroke="none"
                isAnimationActive={!reducedMotion}
                animationBegin={0}
                animationDuration={160}
                onClick={(_, index) => {
                  const slice = slices[index];
                  if (slice) onSelect?.(slice.key);
                }}
              >
                {slices.map((item) => (
                  <Cell
                    key={item.key}
                    fill={item.color}
                    className={cn(
                      "outline-none transition-opacity",
                      onSelect && "cursor-pointer hover:opacity-80",
                    )}
                  />
                ))}
              </Pie>
            </PieChart>
          </ChartContainer>
          <p className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-medium text-2xl tabular-nums">
              {formatNumber(total)}
            </span>
            <span className="text-muted-foreground text-xs">{unit}</span>
          </p>
        </div>
        <ul aria-label={label} className="flex w-full min-w-0 flex-col">
          {items.map((item) => {
            const content = (
              <>
                <span
                  aria-hidden="true"
                  className="w-1.5 shrink-0 self-stretch rounded-sm"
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
                <span className="w-7 text-right tabular-nums">
                  {formatNumber(item.count)}
                </span>
                <span className="w-9 text-right text-muted-foreground tabular-nums">
                  {total > 0
                    ? `${Math.round((item.count / total) * 100)}%`
                    : "–"}
                </span>
              </>
            );
            const row = "flex w-full items-center gap-2 px-2 py-1.5 text-sm";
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
