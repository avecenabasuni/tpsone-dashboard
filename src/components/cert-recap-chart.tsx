import type { ReportCertCounts, ReportCertRow } from "@shared/types";
import type { CSSProperties } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { LOST_STRIPE_BACKGROUND, VizLegend } from "@/components/viz";

const planned = (color: string) =>
  `color-mix(in srgb, ${color} 40%, transparent)`;

const STYLE = {
  trainingDone: { background: "var(--viz-above)" },
  trainingPlanned: { background: planned("var(--viz-above)") },
  certPassed: { background: "var(--viz-won)" },
  certPlanned: { background: planned("var(--viz-won)") },
  certFailed: { background: LOST_STRIPE_BACKGROUND },
} satisfies Record<string, CSSProperties>;

const LEGEND = [
  { label: "Training done", style: STYLE.trainingDone },
  { label: "Training planned", style: STYLE.trainingPlanned },
  { label: "Cert passed", style: STYLE.certPassed },
  { label: "Cert planned", style: STYLE.certPlanned },
  { label: "Cert failed", style: STYLE.certFailed },
];

type Segment = { label: string; value: number; style: CSSProperties };

function trainingSegments(row: ReportCertRow): Segment[] {
  return [
    {
      label: "Training done",
      value: row.training_done,
      style: STYLE.trainingDone,
    },
    {
      label: "Training planned",
      value: row.training_planned,
      style: STYLE.trainingPlanned,
    },
  ];
}

function certSegments(row: ReportCertRow): Segment[] {
  return [
    {
      label: "Cert passed",
      value: row.certification_passed,
      style: STYLE.certPassed,
    },
    {
      label: "Cert planned",
      value: row.certification_planned,
      style: STYLE.certPlanned,
    },
    {
      label: "Cert failed",
      value: row.certification_failed,
      style: STYLE.certFailed,
    },
  ];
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
        className="motion-grow-x flex h-3 gap-0.5 overflow-hidden rounded-full"
        style={{ width: `calc((100% - 2rem) * ${ratio})` }}
      >
        {segments
          .filter((segment) => segment.value > 0)
          .map((segment) => (
            <Tooltip key={segment.label}>
              <TooltipTrigger asChild>
                <span
                  className="h-full basis-0"
                  style={{ ...segment.style, flexGrow: segment.value }}
                />
              </TooltipTrigger>
              <TooltipContent>
                {name} · {segment.label}: {segment.value}
              </TooltipContent>
            </Tooltip>
          ))}
      </div>
      <span className="text-xs tabular-nums">{total}</span>
    </div>
  );
}

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-raised p-4">
      <span className="text-muted-foreground text-xs">{label}</span>
      <span className="font-semibold text-lg tabular-nums">{value}</span>
    </div>
  );
}

/** Rekap training dan sertifikasi: ringkasan angka lalu bar per TPS. */
export function CertRecapChart({
  rows,
  total,
}: {
  rows: ReportCertRow[];
  total: ReportCertCounts;
}) {
  const max = Math.max(
    0,
    ...rows.flatMap((row) => [
      sum(trainingSegments(row)),
      sum(certSegments(row)),
    ]),
  );
  return (
    <TooltipProvider>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          <Tile label="Training selesai" value={total.training_done} />
          <Tile label="Training direncanakan" value={total.training_planned} />
          <Tile label="Sertifikasi lulus" value={total.certification_passed} />
          <Tile label="Sertifikasi gagal" value={total.certification_failed} />
          <Tile label="Ongoing" value={total.ongoing} />
        </div>
        <div className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-3 gap-y-2 text-sm">
          <span />
          <span className="text-muted-foreground text-xs">Training</span>
          <span className="text-muted-foreground text-xs">Sertifikasi</span>
          {rows.map((row) => (
            <div key={row.personnel.id} className="contents">
              <span className="truncate">{row.personnel.short_name}</span>
              <StackedBar
                name={row.personnel.short_name}
                segments={trainingSegments(row)}
                max={max}
              />
              <StackedBar
                name={row.personnel.short_name}
                segments={certSegments(row)}
                max={max}
              />
            </div>
          ))}
        </div>
        <VizLegend items={LEGEND} />
      </div>
    </TooltipProvider>
  );
}
