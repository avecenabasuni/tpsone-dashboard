// Daftar KPI Marketing: tabel di layar lebar, kartu di HP. Baris induk bisa
// dibuka untuk melihat turunannya; sel bulan membuka form capaian.

import { MONTH_LABELS } from "@shared/hoshin";
import {
  formatKpi,
  type KpiNode,
  type KpiRow,
  monthToReport,
  picName,
} from "@shared/kpi";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Paperclip,
  SearchCheck,
} from "lucide-react";
import { Fragment, memo } from "react";
import { IconAction } from "@/components/icon-action";
import { Button } from "@/components/ui/button";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { KpiStatusBadge } from "./kpi-status";

const STICKY = "table-sticky sticky left-0 z-10 border-r";
const NUMBER = "text-right tabular-nums";
const COLUMNS = 6 + MONTH_LABELS.length;

export type KpiListProps = {
  /** Induk dengan turunannya, atau hasil filter tanpa susunan. */
  nodes: readonly KpiNode[];
  year: number;
  today: string;
  /** Turunan tampil di bawah induknya. Hasil filter tampil rata. */
  nested: boolean;
  expanded: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onOpen: (id: string) => void;
  onReport: (id: string, month: number) => void;
};

/** Satu kelompok per kategori, urut kemunculannya di rencana. */
function byCategory(nodes: readonly KpiNode[]): [string, KpiNode[]][] {
  const groups = new Map<string, KpiNode[]>();
  for (const node of nodes) {
    const { category } = node.item;
    groups.set(category, [...(groups.get(category) ?? []), node]);
  }
  return [...groups];
}

function percent(ratio: number | null): string {
  return ratio === null ? "–" : `${Math.round(ratio * 100)}%`;
}

function CheckNote({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span className="inline-flex items-center gap-1 text-warning">
      <SearchCheck className="size-3" aria-hidden="true" />
      Perlu Diperiksa
    </span>
  );
}

function MonthValue({ row, index }: { row: KpiRow; index: number }) {
  const result = row.results[index] ?? null;
  const target = row.item.months[index] ?? 0;
  return (
    <>
      <span className="flex items-center justify-end gap-1">
        {result && result.evidence.length > 0 ? (
          <Paperclip
            className="size-3 text-muted-foreground"
            aria-label="Ada bukti"
          />
        ) : null}
        {result && target > 0 && result.value >= target ? (
          <Check className="size-3.5 text-positive" aria-label="Tercapai" />
        ) : null}
        {result ? (
          formatKpi(result.value)
        ) : (
          <span className="text-muted-foreground">
            <span aria-hidden>—</span>
            <span className="sr-only">Belum dilaporkan</span>
          </span>
        )}
      </span>
      <span className="block text-muted-foreground text-xs">
        {target > 0 ? (
          <>
            <span className="sr-only">Target </span>
            {formatKpi(target)}
          </>
        ) : (
          <span className="sr-only">Tanpa target</span>
        )}
      </span>
    </>
  );
}

type RowProps = Pick<KpiListProps, "onToggle" | "onOpen" | "onReport"> & {
  node: KpiNode;
  depth: number;
  /** `null` bila turunan tidak bisa dibuka dari baris ini. */
  open: boolean | null;
};

const KpiTableRow = memo(function KpiTableRow({
  node,
  depth,
  open,
  onToggle,
  onOpen,
  onReport,
}: RowProps) {
  const { item } = node;
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <TableRow>
      <TableCell className={cn(STICKY, "whitespace-normal")}>
        <div
          className="flex w-80 items-start gap-1"
          style={{ paddingLeft: `${depth * 1.25}rem` }}
        >
          {open === null ? (
            <span className="size-7 shrink-0" />
          ) : (
            <IconAction
              variant="ghost"
              className="size-7 shrink-0"
              aria-expanded={open}
              label={`${open ? "Tutup" : "Buka"} turunan ${item.code}`}
              onClick={() => onToggle(item.id)}
            >
              <Chevron />
            </IconAction>
          )}
          <span className="min-w-0 flex-1">
            <button
              type="button"
              className="line-clamp-2 rounded-sm text-left font-semibold [overflow-wrap:anywhere] outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
              onClick={() => onOpen(item.id)}
            >
              {item.title}
            </button>
            <span className="flex flex-wrap gap-x-2 text-muted-foreground text-xs">
              {item.code}
              {open === null && item.parent_code && (
                <span>KPI induk {item.parent_code}</span>
              )}
              {node.children.length > 0 ? (
                <span>{node.children.length} turunan</span>
              ) : null}
              <CheckNote count={node.notes.length} />
            </span>
          </span>
        </div>
      </TableCell>
      <TableCell>{picName(item)}</TableCell>
      <TableCell>
        <KpiStatusBadge status={node.status} />
      </TableCell>
      <TableCell className={NUMBER}>
        {formatKpi(node.target)}
        <span className="block max-w-32 truncate text-muted-foreground text-xs">
          {item.unit}
        </span>
      </TableCell>
      <TableCell className={NUMBER}>{formatKpi(node.actual)}</TableCell>
      <TableCell className={NUMBER}>{percent(node.ratio)}</TableCell>
      {MONTH_LABELS.map((month, index) => (
        <TableCell key={month} className={cn(NUMBER, "p-1")}>
          {item.editable ? (
            <button
              type="button"
              className="control-focus w-full rounded-md px-2 py-1 text-right hover:bg-raised"
              onClick={() => onReport(item.id, index + 1)}
            >
              <span className="sr-only">
                {node.results[index] ? "Ubah" : "Isi"} capaian KPI {item.code}{" "}
                untuk {month}.{" "}
              </span>
              <MonthValue row={node} index={index} />
            </button>
          ) : (
            <div className="px-2 py-1">
              <MonthValue row={node} index={index} />
            </div>
          )}
        </TableCell>
      ))}
    </TableRow>
  );
});

export function KpiTable({
  nodes,
  year,
  nested,
  expanded,
  onToggle,
  onOpen,
  onReport,
}: KpiListProps) {
  const rows = (list: readonly KpiNode[], depth: number) =>
    list.map((node): React.ReactNode => {
      const canOpen = nested && node.children.length > 0;
      const open = canOpen && expanded.has(node.item.id);
      return (
        <Fragment key={node.item.id}>
          <KpiTableRow
            node={node}
            depth={depth}
            open={canOpen ? open : null}
            onToggle={onToggle}
            onOpen={onOpen}
            onReport={onReport}
          />
          {open ? rows(node.children, depth + 1) : null}
        </Fragment>
      );
    });
  return (
    <div className="flex flex-col gap-2">
      <section
        aria-label={`KPI Marketing ${year}`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll this viewport.
        tabIndex={0}
        className="control-focus table-surface relative max-h-[72svh] overflow-auto overscroll-x-contain scroll-pt-14 rounded-xl"
      >
        <table
          data-slot="table"
          className="w-full caption-bottom border-separate border-spacing-0 text-sm [&_td]:border-b"
        >
          <caption className="sr-only">
            Target dan capaian KPI Marketing per bulan pada {year}
          </caption>
          <TableHeader className="sticky -top-px z-20 bg-card-solid [&_th]:border-b">
            <TableRow>
              <TableHead className={STICKY}>KPI</TableHead>
              <TableHead>PIC</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Target {year}</TableHead>
              <TableHead className="text-right">Capaian</TableHead>
              <TableHead className="text-right">Pencapaian</TableHead>
              {MONTH_LABELS.map((month) => (
                <TableHead key={month} className="min-w-18 pr-3 text-right">
                  {month}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          {byCategory(nodes).map(([category, list]) => (
            <TableBody key={category}>
              <TableRow>
                <th
                  scope="rowgroup"
                  colSpan={COLUMNS}
                  className="border-b bg-activity/5 px-3 py-2 text-left font-semibold text-sm"
                >
                  <span className="sticky left-3">
                    {category}{" "}
                    <span className="font-normal text-muted-foreground">
                      {list.length} KPI
                    </span>
                  </span>
                </th>
              </TableRow>
              {rows(list, 0)}
            </TableBody>
          ))}
        </table>
      </section>
      <p className="text-muted-foreground text-xs">
        Di setiap kolom bulan, capaian ditampilkan di atas target.
        {nodes.some((node) => node.item.editable)
          ? " Pilih sel bulan untuk mengisi atau mengubah capaian."
          : ""}
      </p>
    </div>
  );
}

function KpiCard({
  node,
  today,
  open,
  onToggle,
  onOpen,
  onReport,
  children,
}: Omit<RowProps, "depth"> & { today: string; children?: React.ReactNode }) {
  const { item } = node;
  return (
    <li className="record-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-muted-foreground text-xs">
          {item.code}
          {open === null && item.parent_code && (
            <span className="ml-2">KPI induk {item.parent_code}</span>
          )}
        </span>
        <KpiStatusBadge status={node.status} />
      </div>
      <button
        type="button"
        className="mt-2 line-clamp-3 rounded-sm text-left font-semibold [overflow-wrap:anywhere] outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
        onClick={() => onOpen(item.id)}
      >
        {item.title}
      </button>
      <p className="mt-1 flex flex-wrap gap-x-2 text-muted-foreground text-xs">
        {picName(item)}
        <CheckNote count={node.notes.length} />
      </p>
      <p className="mt-3 text-sm font-semibold tabular-nums [overflow-wrap:anywhere]">
        {formatKpi(node.actual)} dari {formatKpi(node.target)} {item.unit}
        <span className="text-muted-foreground"> ({percent(node.ratio)})</span>
      </p>
      <div
        className="mt-2 h-2 overflow-hidden rounded-full bg-activity/15"
        aria-hidden="true"
      >
        <div
          className="h-full rounded-full bg-activity"
          style={{ width: `${Math.min(1, node.ratio ?? 0) * 100}%` }}
        />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {item.editable ? (
          <Button
            size="sm"
            onClick={() => onReport(item.id, monthToReport(node, today))}
          >
            Isi capaian
          </Button>
        ) : null}
        {open === null ? null : (
          <Button
            size="sm"
            variant="outline"
            className="border-border"
            aria-expanded={open}
            aria-label={
              open
                ? `Tutup turunan ${item.title}`
                : `Buka ${node.children.length} turunan ${item.title}`
            }
            onClick={() => onToggle(item.id)}
          >
            {open ? "Tutup turunan" : `${node.children.length} turunan`}
          </Button>
        )}
      </div>
      {children}
    </li>
  );
}

/** Pengganti tabel di bawah lebar lg. Angka per bulan ada di detail KPI. */
export function KpiCards({ nodes, nested, expanded, ...rest }: KpiListProps) {
  const cards = (list: readonly KpiNode[]) =>
    list.map((node): React.ReactNode => {
      const canOpen = nested && node.children.length > 0;
      const open = canOpen && expanded.has(node.item.id);
      return (
        <KpiCard
          key={node.item.id}
          node={node}
          open={canOpen ? open : null}
          today={rest.today}
          onToggle={rest.onToggle}
          onOpen={rest.onOpen}
          onReport={rest.onReport}
        >
          {open ? (
            <ul className="mt-3 flex flex-col gap-2 border-t pt-3 [&>li]:bg-raised">
              {cards(node.children)}
            </ul>
          ) : null}
        </KpiCard>
      );
    });
  return (
    <div className="flex flex-col gap-6">
      {byCategory(nodes).map(([category, list]) => (
        <section key={category} className="flex flex-col gap-2">
          <h2 className="font-semibold text-sm">
            {category}{" "}
            <span className="font-normal text-muted-foreground">
              {list.length} KPI
            </span>
          </h2>
          <ul className="flex flex-col gap-2">{cards(list)}</ul>
        </section>
      ))}
    </div>
  );
}
