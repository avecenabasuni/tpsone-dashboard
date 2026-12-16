import { formatUsd } from "@shared/format";
import type { ReportKpi } from "@shared/types";
import { AnimatedNumber } from "@/components/animated-number";
import { formatMetric } from "@/lib/team-comparison";

const rupiah = (value: number) => formatMetric(value, "pipeline");

/**
 * Angka utama deck: nilai pipeline Rupiah (ringkas, besar, tipis) dengan
 * jumlah project dan nilai USD di bawahnya. Rupiah dan USD tidak dijumlahkan.
 */
export function PipelineHeadline({
  kpi,
  label = "Pipeline aktif",
}: {
  kpi: ReportKpi;
  label?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className="text-deck-muted text-sm">{label}</span>
      <span className="font-extralight text-[52px] tabular-nums leading-none tracking-tight sm:text-[72px] xl:text-[84px]">
        <AnimatedNumber value={kpi.pipeline_value_idr} format={rupiah} />
      </span>
      <span className="text-deck-muted text-sm tabular-nums">
        {kpi.pipeline_count.toLocaleString("id-ID")} project open
        {kpi.pipeline_value_usd > 0
          ? ` · ${formatUsd(kpi.pipeline_value_usd)}`
          : ""}
      </span>
    </div>
  );
}
