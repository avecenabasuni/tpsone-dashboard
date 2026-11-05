import type { ReportSummary } from "@shared/types";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";

const config = {
  count: { label: "Project", color: "var(--chart-1)" },
} satisfies ChartConfig;

/**
 * Jumlah project per stage untuk periode terpilih (requirements 9.5). Satu
 * series, jadi tanpa legend. Angka persisnya ada di tooltip dan tabel breakdown.
 */
export function FunnelChart({ funnel }: { funnel: ReportSummary["funnel"] }) {
  return (
    <ChartContainer config={config} className="aspect-auto h-72 w-full">
      <BarChart
        accessibilityLayer
        data={funnel}
        layout="vertical"
        margin={{ left: 0, right: 12 }}
      >
        <CartesianGrid horizontal={false} />
        <YAxis
          type="category"
          dataKey="label"
          width={110}
          tickLine={false}
          axisLine={false}
        />
        <XAxis
          type="number"
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
        />
        <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
        <Bar
          dataKey="count"
          fill="var(--color-count)"
          radius={[0, 4, 4, 0]}
          maxBarSize={20}
        />
      </BarChart>
    </ChartContainer>
  );
}
