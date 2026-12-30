import { KIND_LABELS, STATUS_LABELS } from "@shared/schemas/certification";
import type { ReportCertCounts, ReportCertRow } from "@shared/types";
import { type CSSProperties, useState } from "react";
import { DataTooltip } from "@/components/charts/data-popup";
import {
  Tooltip,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { LOST_STRIPE_BACKGROUND, VizLegend } from "@/components/viz";

const planned = (color: string) =>
  `color-mix(in srgb, ${color} 40%, transparent)`;

const STYLE = {
  trainingDone: { background: "var(--chart-3)" },
  trainingPlanned: { background: planned("var(--chart-3)") },
  certPassed: { background: "var(--positive)" },
  certPlanned: { background: planned("var(--positive)") },
  certFailed: { background: LOST_STRIPE_BACKGROUND },
} satisfies Record<string, CSSProperties>;

export const RECAP_LABELS = {
  ...KIND_LABELS,
  training_done: `${KIND_LABELS.training} ${STATUS_LABELS.done}`,
  training_planned: `${KIND_LABELS.training} ${STATUS_LABELS.planned}`,
  certification_passed: `${KIND_LABELS.certification} ${STATUS_LABELS.pass}`,
  certification_planned: `${KIND_LABELS.certification} ${STATUS_LABELS.planned}`,
  certification_failed: `${KIND_LABELS.certification} ${STATUS_LABELS.failed}`,
  ongoing: STATUS_LABELS.ongoing,
} satisfies Record<Exclude<keyof ReportCertCounts, "personnel">, string>;

const TRAINING = ["training_done", "training_planned"] as const;
const CERTS = [
  "certification_passed",
  "certification_planned",
  "certification_failed",
] as const;
const METRICS = [...TRAINING, ...CERTS, "ongoing"] as const;
const styles = {
  training_done: STYLE.trainingDone,
  training_planned: STYLE.trainingPlanned,
  certification_passed: STYLE.certPassed,
  certification_planned: STYLE.certPlanned,
  certification_failed: STYLE.certFailed,
};
const LEGEND = [...TRAINING, ...CERTS].map((key) => ({
  label: RECAP_LABELS[key],
  style: styles[key],
}));

type Segment = { label: string; value: number; style: CSSProperties };
function segmentsFor(
  row: ReportCertRow,
  keys: readonly (keyof typeof styles)[],
): Segment[] {
  return keys.map((key) => ({
    label: RECAP_LABELS[key],
    value: row[key],
    style: styles[key],
  }));
}

const sum = (segments: Segment[]) =>
  segments.reduce((total, segment) => total + segment.value, 0);

function StackedBar({
  name,
  segments,
  max,
}: {
  name: string;
  segments: Segment[];
  max: number;
}) {
  const total = sum(segments);
  const ratio = max > 0 ? total / max : 0;
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <div
        className="data-bar flex h-3 gap-0.5 overflow-hidden rounded-none"
        style={{ width: `calc((100% - 2rem) * ${ratio})` }}
      >
        {segments
          .filter((segment) => segment.value > 0)
          .map((segment) => (
            <Tooltip key={segment.label}>
              <TooltipTrigger asChild>
                <span
                  className="data-share h-full basis-0"
                  style={{ ...segment.style, flexGrow: segment.value }}
                />
              </TooltipTrigger>
              <DataTooltip>
                <span className="block">{name}</span>
                {segment.label}: {segment.value}
              </DataTooltip>
            </Tooltip>
          ))}
      </div>
      <span className="text-xs tabular-nums">{total}</span>
    </div>
  );
}

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-raised p-3 [overflow-wrap:anywhere]">
      <span className="text-muted-foreground text-xs">{label}</span>
      <span className="font-semibold text-lg tabular-nums">{value}</span>
    </div>
  );
}

/** Rekap pelatihan dan sertifikasi: ringkasan angka lalu bar per TPS. */
export function CertRecapChart({
  rows,
  total,
  scoped,
}: {
  scoped: boolean;
  rows: ReportCertRow[];
  total: ReportCertCounts;
}) {
  const [showAll, setShowAll] = useState(false);
  const activeRows = rows.filter(
    (row) =>
      sum(segmentsFor(row, TRAINING)) +
        sum(segmentsFor(row, CERTS)) +
        row.ongoing >
      0,
  );
  const visibleRows = scoped || showAll ? rows : activeRows;
  const max = Math.max(
    0,
    ...rows.flatMap((row) => [
      sum(segmentsFor(row, TRAINING)),
      sum(segmentsFor(row, CERTS)),
    ]),
  );
  return (
    <TooltipProvider>
      <div className="@container/recap flex min-w-0 flex-col gap-4">
        <div className="grid grid-cols-2 gap-2 @min-[360px]/recap:grid-cols-3 @min-[840px]/recap:grid-cols-6">
          {METRICS.map((key) => (
            <Tile key={key} label={RECAP_LABELS[key]} value={total[key]} />
          ))}
        </div>
        {!scoped && (
          <ul className="flex flex-col divide-y divide-border/60 @min-[400px]/recap:hidden">
            {visibleRows.map((row) => (
              <li key={row.personnel.id} className="py-3 text-sm">
                <p className="font-medium break-words">
                  {row.personnel.short_name}
                </p>
                <dl className="mt-2 grid min-[430px]:grid-cols-2 gap-x-3 gap-y-1 text-xs">
                  {METRICS.map((key) => (
                    <div
                      key={key}
                      className="flex items-start justify-between gap-2"
                    >
                      <dt className="text-muted-foreground">
                        {RECAP_LABELS[key]}
                      </dt>
                      <dd className="shrink-0 tabular-nums">{row[key]}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        )}
        <div className="hidden @min-[400px]/recap:block">
          <div className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 text-sm">
            <div className="sticky top-0 z-10 col-span-full grid grid-cols-subgrid items-center border-b border-border/60 bg-card-solid py-2 font-medium text-muted-foreground text-xs">
              <span>Nama</span>
              <span>{RECAP_LABELS.training}</span>
              <span>{RECAP_LABELS.certification}</span>
              <span className="text-right">{RECAP_LABELS.ongoing}</span>
            </div>
            {visibleRows.map((row) => (
              <div key={row.personnel.id} className="contents">
                <span className="truncate">{row.personnel.short_name}</span>
                <StackedBar
                  name={row.personnel.short_name}
                  segments={segmentsFor(row, TRAINING)}
                  max={max}
                />
                <StackedBar
                  name={row.personnel.short_name}
                  segments={segmentsFor(row, CERTS)}
                  max={max}
                />
                <span className="text-right tabular-nums">{row.ongoing}</span>
              </div>
            ))}
          </div>
        </div>
        {!scoped && activeRows.length < rows.length && (
          <button
            type="button"
            className="min-h-10 self-start text-sm text-primary hover:underline"
            onClick={() => setShowAll(!showAll)}
          >
            {showAll
              ? "Sembunyikan anggota tanpa aktivitas"
              : `Tampilkan semua anggota (${rows.length})`}
          </button>
        )}
        <div className="hidden @min-[400px]/recap:block">
          <VizLegend items={LEGEND} />
        </div>
      </div>
    </TooltipProvider>
  );
}
