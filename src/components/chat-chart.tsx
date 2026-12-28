import { formatRupiah, formatUsd } from "@shared/format";
import type { ChartSpec, ChartUnit } from "@shared/schemas/chart";
import { Download } from "lucide-react";
import { useRef, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { SegmentedControl } from "@/components/segmented-control";
import { Button } from "@/components/ui/button";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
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
import {
  chartFileName,
  chartToCsv,
  downloadBlob,
  svgToPng,
} from "@/lib/chart-export";

// Pola garis mengikuti urutan warna pada grafik dan legenda.
const SERIES_DASHES = ["none", "6 3", "2 3", "8 3 2 3", "10 4"] as const;
const SERIES_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
] as const;

const PIE_MAX_SLICES = 5;

const compact = new Intl.NumberFormat("id-ID", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** Nilai lengkap untuk tabel dan tooltip. */
function formatValue(
  value: number | null | undefined,
  unit: ChartUnit,
): string {
  if (value === null || value === undefined) return "–";
  switch (unit) {
    case "idr":
      return formatRupiah(value);
    case "usd":
      return formatUsd(value);
    case "percent":
      return `${value.toLocaleString("id-ID", { maximumFractionDigits: 1 })}%`;
    default:
      return value.toLocaleString("id-ID");
  }
}

/** Nilai ringkas untuk sumbu. */
function formatTick(value: number, unit: ChartUnit): string {
  switch (unit) {
    case "idr":
      return `Rp ${compact.format(value)}`;
    case "usd":
      return `$${compact.format(value)}`;
    case "percent":
      return `${value}%`;
    default:
      return compact.format(value);
  }
}

type View = "chart" | "table";

/**
 * Grafik dari tool `show_chart` di chat: bar, line, area, pie, atau tabel,
 * dengan tampilan tabel dan unduhan PNG/CSV. Data hanya yang dikirim tool.
 */
export function ChatChart({ spec }: { spec: ChartSpec }) {
  const [view, setView] = useState<View>(
    spec.type === "table" ? "table" : "chart",
  );
  const chartRef = useRef<HTMLDivElement>(null);
  const reducedMotion = usePrefersReducedMotion();

  const exportPng = async () => {
    const svg = chartRef.current?.querySelector("svg.recharts-surface");
    if (!(svg instanceof SVGSVGElement)) {
      toast.error("Buka tampilan Grafik untuk mengunduh PNG.");
      return;
    }
    try {
      const styles = getComputedStyle(document.documentElement);
      const colorAt = (index: number) =>
        styles.getPropertyValue(`--chart-${index + 1}`).trim() || "#1747b8";
      const legend =
        spec.type === "pie"
          ? (() => {
              const slices = pieSlices(spec);
              const total = slices.reduce((sum, s) => sum + s.value, 0) || 1;
              return slices.map((slice, index) => ({
                label: slice.label,
                color: colorAt(index),
                detail: `${formatValue(slice.value, spec.unit)} (${Math.round((slice.value / total) * 100)}%)`,
              }));
            })()
          : spec.series.length > 1
            ? spec.series.map((series, index) => ({
                label: series.name,
                color: colorAt(index),
                dash:
                  spec.type === "line" || spec.type === "area"
                    ? SERIES_DASHES[index]
                    : undefined,
              }))
            : [];
      const blob = await svgToPng(svg, {
        title: spec.title,
        background: styles.getPropertyValue("--card-solid").trim() || "#ffffff",
        foreground: styles.getPropertyValue("--foreground").trim() || "#111827",
        legend,
      });
      downloadBlob(blob, chartFileName(spec.title, "png"));
    } catch {
      toast.error("PNG gagal dibuat. Coba unduh CSV.");
    }
  };

  const exportCsv = () => {
    downloadBlob(
      new Blob([chartToCsv(spec)], { type: "text/csv;charset=utf-8" }),
      chartFileName(spec.title, "csv"),
    );
  };

  return (
    <figure className="@container flex w-full min-w-0 flex-col gap-3 rounded-2xl border bg-card p-4">
      <figcaption className="flex flex-col gap-0.5">
        <span className="font-medium">{spec.title}</span>
        {spec.description ? (
          <span className="text-muted-foreground text-xs">
            {spec.description}
          </span>
        ) : null}
      </figcaption>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {spec.type === "table" ? (
          <span />
        ) : (
          <SegmentedControl
            value={view}
            onChange={setView}
            label={`Tampilan ${spec.title}`}
            options={[
              { value: "chart", label: "Grafik" },
              { value: "table", label: "Tabel" },
            ]}
          />
        )}
        <div className="flex gap-1">
          {view === "chart" && spec.type !== "table" ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void exportPng()}
            >
              <Download />
              PNG
            </Button>
          ) : null}
          <Button type="button" variant="ghost" size="sm" onClick={exportCsv}>
            <Download />
            CSV
          </Button>
        </div>
      </div>

      {view === "table" || spec.type === "table" ? (
        <ChartTable spec={spec} />
      ) : (
        <div ref={chartRef} className="flex flex-col gap-2">
          {spec.type === "pie" ? (
            <PieView spec={spec} animate={!reducedMotion} />
          ) : (
            <CartesianView spec={spec} animate={!reducedMotion} />
          )}
        </div>
      )}
    </figure>
  );
}

function Legend({
  items,
  lines,
}: {
  items: { name: string; color: string }[];
  lines: boolean;
}) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {items.map((item, index) => (
        <li key={item.name} className="flex items-center gap-1.5">
          {lines ? (
            <svg aria-hidden="true" width="24" height="8">
              <path
                d="M0 4h24"
                stroke={item.color}
                strokeWidth="2"
                strokeDasharray={SERIES_DASHES[index]}
              />
            </svg>
          ) : (
            <span
              aria-hidden="true"
              className="h-2 w-3 rounded-sm"
              style={{ background: item.color }}
            />
          )}
          {item.name}
        </li>
      ))}
    </ul>
  );
}

function CartesianView({
  spec,
  animate,
}: {
  spec: ChartSpec;
  animate: boolean;
}) {
  const keys = spec.series.map((_, index) => `s${index}`);
  const config = Object.fromEntries(
    spec.series.map((series, index) => [
      keys[index],
      { label: series.name, color: SERIES_COLORS[index] },
    ]),
  ) satisfies ChartConfig;
  const data = spec.categories.map((label, row) => ({
    label,
    ...Object.fromEntries(
      spec.series.map((series, index) => [keys[index], series.values[row]]),
    ),
  }));
  const summary = `${spec.title}. ${spec.categories
    .map(
      (label, row) =>
        `${label}: ${spec.series
          .map((s) => `${s.name} ${formatValue(s.values[row], spec.unit)}`)
          .join(", ")}`,
    )
    .join("; ")}.`;
  const axes = (
    <>
      <CartesianGrid vertical={false} strokeDasharray="3 5" />
      <XAxis
        dataKey="label"
        tickLine={false}
        axisLine={false}
        interval="preserveStartEnd"
        minTickGap={8}
      />
      <YAxis
        tickLine={false}
        axisLine={false}
        width={spec.unit === "idr" ? 64 : 44}
        tickFormatter={(value: number) => formatTick(value, spec.unit)}
      />
      <ChartTooltip
        content={
          <ChartTooltipContent
            formatter={(value, name) => (
              <span className="flex w-full justify-between gap-3">
                <span className="text-muted-foreground">
                  {config[name as keyof typeof config]?.label ?? String(name)}
                </span>
                <span className="font-medium tabular-nums">
                  {formatValue(Number(value), spec.unit)}
                </span>
              </span>
            )}
          />
        }
      />
    </>
  );
  const common = {
    data,
    margin: { left: 4, right: 8, top: 8, bottom: 0 },
    accessibilityLayer: false,
  };

  return (
    <>
      {spec.series.length > 1 ? (
        <Legend
          lines={spec.type === "line" || spec.type === "area"}
          items={spec.series.map((s, i) => ({
            name: s.name,
            color: SERIES_COLORS[i] ?? SERIES_COLORS[0],
          }))}
        />
      ) : null}
      <p className="sr-only">{summary}</p>
      <ChartContainer
        aria-hidden="true"
        config={config}
        className="aspect-auto h-56 w-full"
      >
        {spec.type === "line" ? (
          <LineChart {...common}>
            {axes}
            {keys.map((key, index) => (
              <Line
                strokeDasharray={SERIES_DASHES[index]}
                key={key}
                dataKey={key}
                type="linear"
                stroke={`var(--color-${key})`}
                strokeWidth={2}
                dot={{ r: 3, fill: `var(--color-${key})`, strokeWidth: 0 }}
                connectNulls={false}
                isAnimationActive={animate}
                animationBegin={0}
                animationDuration={160}
              />
            ))}
          </LineChart>
        ) : spec.type === "area" ? (
          <AreaChart {...common}>
            {axes}
            {keys.map((key, index) => (
              <Area
                strokeDasharray={SERIES_DASHES[index]}
                key={key}
                dataKey={key}
                type="linear"
                stackId={spec.stacked ? "a" : undefined}
                stroke={`var(--color-${key})`}
                fill={`var(--color-${key})`}
                fillOpacity={0.18}
                dot={{ r: 3, fill: `var(--color-${key})` }}
                strokeWidth={2}
                isAnimationActive={animate}
                animationBegin={0}
                animationDuration={160}
              />
            ))}
          </AreaChart>
        ) : (
          <BarChart {...common}>
            {axes}
            {keys.map((key) => (
              <Bar
                key={key}
                dataKey={key}
                stackId={spec.stacked ? "a" : undefined}
                fill={`var(--color-${key})`}
                radius={0}
                isAnimationActive={animate}
                animationBegin={0}
                animationDuration={160}
              />
            ))}
          </BarChart>
        )}
      </ChartContainer>
    </>
  );
}

/** Irisan pie: maksimal 5, sisanya digabung jadi "Lainnya" (warna tidak diputar). */
function pieSlices(spec: ChartSpec) {
  const values = spec.series[0]?.values ?? [];
  const slices = spec.categories
    .map((label, index) => ({ label, value: values[index] ?? 0 }))
    .filter((slice) => slice.value > 0)
    .sort((a, b) => b.value - a.value);
  if (slices.length <= PIE_MAX_SLICES) return slices;
  const head = slices.slice(0, PIE_MAX_SLICES - 1);
  const rest = slices
    .slice(PIE_MAX_SLICES - 1)
    .reduce((sum, slice) => sum + slice.value, 0);
  return [...head, { label: "Lainnya", value: rest }];
}

function PieView({ spec, animate }: { spec: ChartSpec; animate: boolean }) {
  const slices = pieSlices(spec);
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const config = Object.fromEntries(
    slices.map((slice, index) => [
      `p${index}`,
      { label: slice.label, color: SERIES_COLORS[index] },
    ]),
  ) satisfies ChartConfig;
  return (
    <div className="flex flex-col items-center gap-3 @md:flex-row">
      <p className="sr-only">
        {`${spec.title}. ${slices
          .map(
            (s) =>
              `${s.label} ${formatValue(s.value, spec.unit)} (${Math.round((s.value / (total || 1)) * 100)}%)`,
          )
          .join(", ")}.`}
      </p>
      <ChartContainer
        aria-hidden="true"
        config={config}
        className="aspect-square h-48 shrink-0"
      >
        <PieChart accessibilityLayer={false}>
          <Pie
            data={slices.map((slice, index) => ({
              ...slice,
              key: `p${index}`,
            }))}
            dataKey="value"
            nameKey="key"
            innerRadius="55%"
            outerRadius="90%"
            paddingAngle={2}
            stroke="var(--card)"
            strokeWidth={2}
            isAnimationActive={animate}
            animationBegin={0}
            animationDuration={160}
          >
            {slices.map((slice, index) => (
              <Cell key={slice.label} fill={SERIES_COLORS[index]} />
            ))}
          </Pie>
          <ChartTooltip
            content={
              <ChartTooltipContent
                hideLabel
                formatter={(value, name) => (
                  <span className="flex w-full justify-between gap-3">
                    <span className="text-muted-foreground">
                      {config[name as keyof typeof config]?.label ??
                        String(name)}
                    </span>
                    <span className="font-medium tabular-nums">
                      {formatValue(Number(value), spec.unit)}
                    </span>
                  </span>
                )}
              />
            }
          />
        </PieChart>
      </ChartContainer>
      <ul className="flex w-full flex-col gap-1.5 text-sm">
        {slices.map((slice, index) => (
          <li key={slice.label} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-2.5 shrink-0 rounded-sm"
              style={{ background: SERIES_COLORS[index] }}
            />
            <span className="min-w-0 flex-1 truncate">{slice.label}</span>
            {/* Nilai ringkas di legenda; nilai lengkap ada di tooltip dan tabel. */}
            <span className="whitespace-nowrap tabular-nums">
              {spec.unit === "percent"
                ? formatValue(slice.value, spec.unit)
                : formatTick(slice.value, spec.unit)}
            </span>
            <span className="w-10 text-right text-muted-foreground text-xs tabular-nums">
              {Math.round((slice.value / (total || 1)) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ChartTable({ spec }: { spec: ChartSpec }) {
  return (
    <div className="max-h-72 overflow-auto">
      <Table aria-label={spec.title}>
        <TableHeader>
          <TableRow>
            <TableHead>Kategori</TableHead>
            {spec.series.map((series) => (
              <TableHead key={series.name} className="text-right">
                {series.name}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {spec.categories.map((category, row) => (
            <TableRow key={category}>
              <TableCell className="whitespace-nowrap">{category}</TableCell>
              {spec.series.map((series) => (
                <TableCell
                  key={series.name}
                  className="text-right tabular-nums"
                >
                  {formatValue(series.values[row], spec.unit)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
