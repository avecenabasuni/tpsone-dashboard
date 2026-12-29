import type { DealCurrency } from "@shared/schemas/project";
import type { InsightsResponse } from "@shared/types";
import { SalesChart } from "./executive-charts";

/** PS menyertakan In Funnel dalam potensi maksimum, di atas forecast. */
export function QuarterForecast({
  insights,
  currency,
  rateLabel,
}: {
  insights: InsightsResponse;
  currency: DealCurrency;
  rateLabel: string;
}) {
  return (
    <SalesChart
      targets={insights}
      currency={currency}
      potential
      rateLabel={rateLabel}
    />
  );
}
