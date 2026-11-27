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
          <LabelList
            dataKey="total"
            position="top"
            className="fill-foreground text-xs"
          />
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}
