import { formatRupiah, formatUsd } from "@shared/format";
import { TENANT_DIVISION_LABELS, type TenantDivision } from "@shared/tenant";
import type { ReportDivisionRow } from "@shared/types";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Clock, ListFilter } from "lucide-react";
import { type CSSProperties, useState } from "react";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { AnimatedNumber } from "@/components/animated-number";
import { ReportCardHeader, ViewToggle } from "@/components/report-card-header";
import { SegmentedControl } from "@/components/segmented-control";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
} from "@/components/ui/chart";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { usePrefersReducedMotion } from "@/hooks/use-reduced-motion";
import { useReveal } from "@/hooks/use-reveal";
import { saveTenantSelection } from "@/lib/me";
import {
  COMPARISON_METRIC_LABELS,
  COMPARISON_METRICS,
  type ComparisonMetric,
  DIVISION_COLOR,
  type DivisionTrendRow,
  divisionTrendRows,
  formatMetric,
} from "@/lib/team-comparison";
import { getSelected } from "@/lib/tenant-selection";
import { ScoreBar } from "./score-bar";

type View = "chart" | "table";
const VIEWS: { value: View; label: string }[] = [
  { value: "chart", label: "Grafik" },
  { value: "table", label: "Tabel" },
];

const monthShort = new Intl.DateTimeFormat("id-ID", {
  month: "short",
  timeZone: "UTC",
});
const monthLong = new Intl.DateTimeFormat("id-ID", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const toDate = (month: string) => new Date(`${month}-01T00:00:00Z`);

const rupiah = (value: number) => formatMetric(value, "pipeline");

function periodText(month: string): string {
  return month === "ALL" ? "Semua periode" : monthLong.format(toDate(month));
}

/**
 * Performa per divisi untuk GM/Eksekutif (`report.by_division`): kartu TPS
 * dan PS berdampingan, tren 6 bulan keduanya pada satu sumbu, dan tombol
 * untuk membuka rincian tim satu divisi (mengganti pilihan tim di topbar).
 */
export function DivisionPerformance({
  rows,
  month,
}: {
  rows: ReportDivisionRow[];
  month: string;
}) {
  const [view, setView] = useState<View>("chart");
  // Default Project: Pipeline per bulan hanya perkiraan (lihat DivisionTrend).
  const [metric, setMetric] = useState<ComparisonMetric>("projects");
  const { revealProps } = useReveal<HTMLDivElement>();
  const drill = useDivisionDrill();

  return (
    <Card className="motion-reveal min-w-0" {...revealProps}>
      <ReportCardHeader
        title="Performa divisi"
        subtitle={`${rows.map((r) => TENANT_DIVISION_LABELS[r.division]).join(" dan ")} · ${periodText(month)}`}
        actions={
          <ViewToggle
            value={view}
            onChange={setView}
            options={VIEWS}
            label="Tampilan Performa divisi"
          />
        }
      />
      <CardContent key={view} className="motion-fade flex flex-col gap-8">
        {view === "table" ? (
          <DivisionTable rows={rows} />
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              {rows.map((row, index) => (
                <DivisionTile
                  key={row.division}
                  row={row}
                  index={index}
                  drilling={drill.pending === row.division}
                  onDrill={() => drill.open(row)}
                />
              ))}
            </div>
            <DivisionTrend rows={rows} metric={metric} onMetric={setMetric} />
          </>
        )}
        <p className="text-muted-foreground text-xs">
          Deal bersama TPS dan PS dihitung di setiap divisi yang ikut, jadi
          jumlah per divisi bisa lebih besar dari total gabungan di atas.
        </p>
      </CardContent>
    </Card>
  );
}

/**
 * Ganti pilihan tim ke semua tim satu divisi. Berhasil: toast dengan tombol
 * "Kembalikan" ke pilihan sebelumnya. Gagal: pilihan lama tetap + toast.
 */
function useDivisionDrill() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [pending, setPending] = useState<TenantDivision | null>(null);

  async function apply(ids: readonly string[]) {
    await saveTenantSelection(queryClient, [...ids]);
    await router.invalidate();
  }

  async function open(row: ReportDivisionRow) {
    if (pending) return;
    const previous = [...getSelected()];
    const name = TENANT_DIVISION_LABELS[row.division];
    setPending(row.division);
    try {
      await apply(row.tenants.map((tenant) => tenant.id));
      toast.success(`Menampilkan tim ${name} saja.`, {
        action: {
          label: "Kembalikan",
          onClick: () => {
            apply(previous).catch((error: unknown) => {
              toast.error(
                error instanceof Error
                  ? error.message
                  : "Gagal menyimpan pilihan tim.",
              );
            });
          },
        },
      });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Gagal menyimpan pilihan tim.",
      );
    } finally {
      setPending(null);
    }
  }
  return { pending, open };
}

function DivisionTile({
  row,
  index,
  drilling,
  onDrill,
}: {
  row: ReportDivisionRow;
  index: number;
  drilling: boolean;
  onDrill: () => void;
}) {
  const { kpi } = row;
  const name = TENANT_DIVISION_LABELS[row.division];
  return (
    <article
      aria-label={`Divisi ${name}`}
      className="motion-enter relative flex min-w-0 flex-col gap-6 overflow-hidden rounded-2xl bg-raised p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] [--score-halo:var(--raised)] sm:p-6"
      style={{ "--enter-delay": `${120 + index * 90}ms` } as CSSProperties}
    >
      {/* Garis identitas divisi (warna sama dengan grafik di bawah). */}
      <span
        aria-hidden="true"
        className="motion-grow-x absolute inset-x-0 top-0 h-1 origin-left"
        style={{ background: DIVISION_COLOR[row.division] }}
      />
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="font-medium text-xl tracking-tight">{name}</h3>
          <p className="text-muted-foreground text-xs tabular-nums">
            {row.tenants.length} tim · {row.members} personel
          </p>
        </div>
        {row.stale > 0 ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-warning/15 px-2.5 py-1 font-medium text-foreground text-xs tabular-nums">
            <Clock className="size-3 text-warning" aria-hidden="true" />
            {row.stale} perlu update
          </span>
        ) : (
          <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-muted-foreground text-xs">
            Semua terkini
          </span>
        )}
      </header>

      <div className="flex min-w-0 flex-col gap-1.5">
        <span className="text-muted-foreground text-sm">Pipeline aktif</span>
        <span className="truncate font-extralight text-[40px] tabular-nums leading-none tracking-tight sm:text-5xl">
          <AnimatedNumber value={kpi.pipeline_value_idr} format={rupiah} />
        </span>
        <span className="text-muted-foreground text-xs tabular-nums">
          {kpi.pipeline_count.toLocaleString("id-ID")} project open
          {kpi.pipeline_value_usd > 0
            ? ` · ${formatUsd(kpi.pipeline_value_usd)}`
            : ""}
        </span>
      </div>

      <dl className="grid grid-cols-3 gap-3">
        <TileStat label="Projects" value={kpi.projects_handled} />
        <TileStat label="Close Won" value={kpi.close_won} />
        <TileStat label="Close Lost" value={kpi.close_lost} />
      </dl>

      <ScoreBar value={kpi.win_rate} label="Win Rate" />

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start border-border hover:bg-muted"
        disabled={drilling}
        onClick={onDrill}
      >
        <ListFilter />
        {drilling ? "Mengganti pilihan…" : `Lihat tim ${name}`}
      </Button>
    </article>
  );
}

function TileStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="truncate text-muted-foreground text-xs">{label}</dt>
      <dd className="font-light text-2xl tabular-nums tracking-tight">
        <AnimatedNumber value={value} />
      </dd>
    </div>
  );
}

/** Tooltip pill gelap: bulan dan nilai tiap divisi. */
function DivisionTooltip({
  active,
  payload,
  metric,
  divisions,
}: {
  active?: boolean;
  payload?: readonly { payload?: DivisionTrendRow }[];
  metric: ComparisonMetric;
  divisions: TenantDivision[];
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="flex min-w-36 flex-col gap-1.5 rounded-2xl bg-foreground px-3.5 py-2.5 text-background text-xs shadow-popover">
      <span className="opacity-70">{monthLong.format(toDate(row.month))}</span>
      {divisions.map((division) => (
        <span
          key={division}
          className="flex items-center justify-between gap-4"
        >
          <span className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-1 w-3 rounded-full"
              style={{ background: DIVISION_COLOR[division] }}
            />
            {TENANT_DIVISION_LABELS[division]}
          </span>
          <span className="font-medium tabular-nums">
            {formatMetric(row[division] ?? null, metric)}
          </span>
        </span>
      ))}
    </div>
  );
}

/**
 * Tren 6 bulan TPS vs PS untuk satu metrik pilihan, satu sumbu. Pipeline per
 * bulan memakai status project saat ini (project yang sudah close tidak
 * terhitung di bulan lalu), jadi diberi keterangan "perkiraan".
 */
function DivisionTrend({
  rows,
  metric,
  onMetric,
}: {
  rows: ReportDivisionRow[];
  metric: ComparisonMetric;
  onMetric: (metric: ComparisonMetric) => void;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const divisions = rows.map((row) => row.division);
  const data = divisionTrendRows(rows, metric);
  const last = data.at(-1);
  const config = Object.fromEntries(
    divisions.map((division) => [
      division,
      {
        label: TENANT_DIVISION_LABELS[division],
        color: DIVISION_COLOR[division],
      },
    ]),
  ) satisfies ChartConfig;

  const summary = `${COMPARISON_METRIC_LABELS[metric]} 6 bulan terakhir. ${data
    .map(
      (row) =>
        `${monthShort.format(toDate(row.month))}: ${divisions
          .map(
            (division) =>
              `${TENANT_DIVISION_LABELS[division]} ${formatMetric(row[division] ?? null, metric)}`,
          )
          .join(", ")}`,
    )
    .join("; ")}.`;

  return (
    <section
      aria-label="Tren divisi 6 bulan"
      className="flex min-w-0 flex-col gap-4 border-t pt-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h3 className="font-medium">
            {divisions.map((d) => TENANT_DIVISION_LABELS[d]).join(" vs ")}
          </h3>
          <p className="text-muted-foreground text-xs">
            {metric === "pipeline"
              ? "6 bulan terakhir · perkiraan: nilai project tiap bulan yang saat ini masih open"
              : "6 bulan terakhir"}
          </p>
        </div>
        <SegmentedControl
          value={metric}
          onChange={onMetric}
          label="Metrik tren divisi"
          className="max-w-full overflow-x-auto"
          options={COMPARISON_METRICS.map((m) => ({
            value: m,
            label: COMPARISON_METRIC_LABELS[m],
          }))}
        />
      </div>
      {/* Legenda dengan nilai bulan terakhir (label langsung per seri). */}
      <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {divisions.map((division) => (
          <li key={division} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-1 w-5 rounded-full"
              style={{ background: DIVISION_COLOR[division] }}
            />
            <span>{TENANT_DIVISION_LABELS[division]}</span>
            <span className="font-medium tabular-nums">
              {formatMetric(last?.[division] ?? null, metric)}
            </span>
            {last ? (
              <span className="text-muted-foreground text-xs">
                {monthShort.format(toDate(last.month))}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="sr-only">{summary}</p>
      <ChartContainer
        aria-hidden="true"
        config={config}
        className="aspect-auto h-56 w-full"
      >
        <LineChart
          key={metric}
          accessibilityLayer={false}
          data={data}
          margin={{ left: 4, right: 12, top: 8, bottom: 0 }}
        >
          <CartesianGrid vertical={false} strokeDasharray="3 5" />
          <XAxis
            dataKey="month"
            tickLine={false}
            axisLine={false}
            tickFormatter={(month: string) => monthShort.format(toDate(month))}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={metric === "pipeline" ? 76 : 40}
            allowDecimals={metric === "win_rate"}
            domain={metric === "win_rate" ? [0, 1] : [0, "auto"]}
            tickFormatter={(value: number) => formatMetric(value, metric)}
          />
          <ChartTooltip
            cursor={{
              stroke: "var(--muted-foreground)",
              strokeDasharray: "3 3",
            }}
            content={<DivisionTooltip metric={metric} divisions={divisions} />}
          />
          {divisions.map((division) => (
            <Line
              key={division}
              type="monotone"
              dataKey={division}
              stroke={`var(--color-${division})`}
              strokeWidth={2}
              dot={{
                r: 4,
                strokeWidth: 2,
                stroke: "var(--card)",
                fill: `var(--color-${division})`,
              }}
              activeDot={{
                r: 5,
                strokeWidth: 2,
                stroke: "var(--card)",
                fill: `var(--color-${division})`,
              }}
              connectNulls={false}
              isAnimationActive={!reducedMotion}
              animationDuration={900}
              animationEasing="ease-out"
            />
          ))}
        </LineChart>
      </ChartContainer>
    </section>
  );
}

function DivisionTable({ rows }: { rows: ReportDivisionRow[] }) {
  return (
    <div className="overflow-x-auto">
      <Table aria-label="Performa per divisi">
        <TableHeader>
          <TableRow>
            <TableHead>Divisi</TableHead>
            <TableHead className="text-right">Tim</TableHead>
            <TableHead className="text-right">Personel</TableHead>
            <TableHead className="text-right">Projects Handled</TableHead>
            <TableHead className="text-right">Close Won</TableHead>
            <TableHead className="text-right">Close Lost</TableHead>
            <TableHead className="text-right">Pipeline</TableHead>
            <TableHead className="text-right">Win Rate</TableHead>
            <TableHead className="text-right">Perlu update</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ division, tenants, members, stale, kpi }) => (
            <TableRow key={division}>
              <TableCell className="whitespace-nowrap font-medium">
                {TENANT_DIVISION_LABELS[division]}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {tenants.length}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {members}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {kpi.projects_handled}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {kpi.close_won}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {kpi.close_lost}
              </TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums">
                {kpi.pipeline_count} ({formatRupiah(kpi.pipeline_value_idr)} ·{" "}
                {formatUsd(kpi.pipeline_value_usd)})
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatMetric(kpi.win_rate, "win_rate")}
              </TableCell>
              <TableCell className="text-right tabular-nums">{stale}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
