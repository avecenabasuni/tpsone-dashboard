import { MONTH_LABELS } from "@shared/hoshin";
import { KPI_STATUS_LABELS, type KpiStatus } from "@shared/kpi";
import { DonutChart } from "@/components/charts/donut-chart";
import { InfoHint } from "@/components/info-hint";

const COLORS: Record<KpiStatus, string> = {
  achieved: "var(--positive)",
  on_track: "var(--activity)",
  behind: "var(--warning)",
  upcoming: "var(--muted-foreground)",
};
const DONUT_ORDER = ["achieved", "on_track", "behind", "upcoming"] as const;

export function KpiStatusChart({
  title,
  done,
  year,
  counts,
  onSelect,
}: {
  title: string;
  done: number;
  year: number;
  counts: Record<KpiStatus, number>;
  onSelect?: (status: KpiStatus) => void;
}) {
  return (
    <>
      <div>
        <div className="flex items-center gap-1">
          <h2 className="text-lg font-semibold">{title}</h2>
          <InfoHint label={`Tentang ${title}`}>
            {done === 0
              ? `Belum ada bulan yang berakhir pada ${year}.`
              : `KPI tertinggal jika capaiannya di bawah target kumulatif hingga ${MONTH_LABELS[done - 1]} ${year}.`}
          </InfoHint>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">Tahun {year}</p>
      </div>
      <div className="my-auto py-3">
        <DonutChart
          summary
          label={title}
          unit="KPI"
          onSelect={onSelect}
          items={DONUT_ORDER.map((status) => ({
            key: status,
            label: KPI_STATUS_LABELS[status],
            count: counts[status],
            color: COLORS[status],
          }))}
        />
      </div>
    </>
  );
}
