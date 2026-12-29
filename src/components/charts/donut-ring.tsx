import { Cell, matchByDataKey, Pie, PieChart } from "recharts";
import { ChartContainer, chartMotion } from "@/components/ui/chart";
import { usePrefersReducedMotion } from "@/hooks/use-reduced-motion";
import { cn } from "@/lib/utils";

import type { DonutItem } from "./donut-chart";

export default function DonutRing({
  slices,
  onSelect,
}: {
  slices: DonutItem<string>[];
  onSelect?: (index: number) => void;
}) {
  const reducedMotion = usePrefersReducedMotion();
  return (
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
          {...chartMotion}
          animationMatchBy={matchByDataKey("key")}
          onClick={(_, index) => {
            const slice = slices[index];
            if (slice) onSelect?.(index);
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
  );
}
