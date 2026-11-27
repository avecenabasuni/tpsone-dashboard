import type { ReportSummary } from "@shared/types";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  XAxis,
  YAxis,
} from "recharts";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { weekLabel } from "@/lib/week-label";

const config = {
  total: { label: "Aktivitas", color: "var(--viz-seq)" },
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
  const data = productivity.weeks.map((week, index) => ({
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
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          interval="preserveStartEnd"
        />
        <YAxis allowDecimals={false} tickLine={false} axisLine={false} />
        <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
        <Bar
          dataKey="total"
          fill="var(--color-total)"
          radius={[4, 4, 0, 0]}
          maxBarSize={32}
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
