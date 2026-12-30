import type { ReportSummary } from "@shared/types";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  matchByDataKey,
  XAxis,
  YAxis,
} from "recharts";
import { dataPopup } from "@/components/charts/data-popup";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  chartMotion,
} from "@/components/ui/chart";
import { usePrefersReducedMotion } from "@/hooks/use-reduced-motion";
import { weekLabel } from "@/lib/week-label";

const config = {
  total: { label: "Aktivitas", color: "var(--activity)" },
} satisfies ChartConfig;

/** Satu bulan paling banyak 6 minggu (dipotong di batas bulan). */
const MAX_LABELED_WEEKS = 6;

/**
 * Jumlah aktivitas per minggu untuk TPS di laporan (requirements 9.7). Grafik
 * memakai satu series (total), karena satu warna per TPS tidak cukup untuk tim
 * sekitar 10 orang. Rincian per TPS ada di heatmap di bawah grafik.
 */
export function ActivityTrendChart({
  productivity,
}: {
  productivity: ReportSummary["productivity"];
}) {
  const reducedMotion = usePrefersReducedMotion();
  const data = productivity.weeks.map((week, index) => ({
    start: week.start,
    label: weekLabel(week),
    total: productivity.series.reduce(
      (sum, series) => sum + (series.counts[index] ?? 0),
      0,
    ),
  }));
  // Mode "Semua" bisa puluhan minggu; label angka di atas tiap batang jadi
  // bertumpuk, jadi angka hanya lewat tooltip.
  const showLabels = data.length <= MAX_LABELED_WEEKS;

  return (
    <ChartContainer config={config} className="aspect-auto h-60 w-full">
      <BarChart
        accessibilityLayer
        data={data}
        margin={{ left: -16, right: 8, top: 20 }}
      >
        <CartesianGrid vertical={false} strokeDasharray="3 4" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          interval="preserveStartEnd"
        />
        <YAxis allowDecimals={false} tickLine={false} axisLine={false} />
        <ChartTooltip
          isAnimationActive={false}
          cursor={false}
          content={<ChartTooltipContent className={dataPopup} />}
        />
        <Bar
          dataKey="total"
          fill="var(--color-total)"
          radius={0}
          maxBarSize={28}
          isAnimationActive={!reducedMotion}
          {...chartMotion}
          animationMatchBy={matchByDataKey("start")}
        >
          {showLabels ? (
            <LabelList
              dataKey="total"
              position="top"
              className="fill-foreground text-xs"
            />
          ) : null}
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}
