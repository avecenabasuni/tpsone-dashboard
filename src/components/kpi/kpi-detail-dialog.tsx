// Detail satu KPI: teks lengkap, target dan capaian per bulan beserta buktinya,
// dan hal yang perlu dicek.
import { MONTH_LABELS } from "@shared/hoshin";
import { formatKpi, type KpiNode, picName } from "@shared/kpi";
import { ExternalLink, Pencil } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { KpiStatusBadge } from "./kpi-status";

function Text({ label, children }: { label: string; children: ReactNode }) {
  if (!children) return null;
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="whitespace-pre-line break-words text-sm">{children}</dd>
    </div>
  );
}

function linkLabel(url: string): string {
  const { hostname, pathname } = new URL(url);
  return hostname.replace(/^www\./, "") + (pathname === "/" ? "" : pathname);
}

function MonthTable({
  node: { item, results },
  onReport,
}: {
  node: KpiNode;
  onReport: (id: string, month: number) => void;
}) {
  return (
    <Table className="table-fixed">
      <caption className="sr-only">Target dan Capaian per Bulan</caption>
      <TableHeader>
        <TableRow>
          <TableHead className="px-2">Bulan</TableHead>
          <TableHead className="px-2 text-right">Target</TableHead>
          <TableHead className="px-2 text-right">Capaian</TableHead>
          {item.editable ? (
            <TableHead className="w-18">
              <span className="sr-only">Aksi</span>
            </TableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {MONTH_LABELS.map((month, index) => {
          const result = results[index] ?? null;
          const target = item.months[index] ?? 0;
          const proof =
            result !== null && (result.note || result.evidence.length > 0);
          return (
            <Fragment key={month}>
              <TableRow className={cn(proof && "border-0")}>
                <TableCell className="px-2">{month}</TableCell>
                <TableCell className="px-2 text-right text-muted-foreground tabular-nums">
                  {target > 0 ? formatKpi(target) : "–"}
                </TableCell>
                <TableCell className="px-2 text-right tabular-nums">
                  {result ? formatKpi(result.value) : "–"}
                </TableCell>
                {item.editable ? (
                  <TableCell className="p-1 text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`${result ? "Ubah" : "Isi"} capaian ${month}`}
                      onClick={() => onReport(item.id, index + 1)}
                    >
                      {result ? "Ubah" : "Isi"}
                    </Button>
                  </TableCell>
                ) : null}
              </TableRow>
              {proof ? (
                <TableRow>
                  <TableCell
                    colSpan={item.editable ? 4 : 3}
                    className="whitespace-normal px-2 pt-0 text-xs"
                  >
                    {result.note ? (
                      <p className="whitespace-pre-line break-words text-muted-foreground">
                        {result.note}
                      </p>
                    ) : null}
                    {result.evidence.map((url) => (
                      <a
                        key={url}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 flex w-fit max-w-full items-center gap-1 underline underline-offset-4"
                      >
                        <ExternalLink
                          className="size-3 shrink-0"
                          aria-hidden="true"
                        />
                        <span className="truncate">{linkLabel(url)}</span>
                      </a>
                    ))}
                  </TableCell>
                </TableRow>
              ) : null}
            </Fragment>
          );
        })}
      </TableBody>
    </Table>
  );
}

export function KpiDetailDialog({
  node,
  onClose,
  onReport,
  onEdit,
  onOpen,
}: {
  node: KpiNode;
  onClose: () => void;
  onReport: (id: string, month: number) => void;
  /** Kosong bila pengguna tidak boleh mengubah rencana. */
  onEdit: ((id: string) => void) | null;
  onOpen: (id: string) => void;
}) {
  const { item } = node;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader className="text-left">
          <DialogDescription>
            {item.category} {item.year} ({item.code})
          </DialogDescription>
          <DialogTitle className="text-lg leading-snug [overflow-wrap:anywhere]">
            {item.title}
          </DialogTitle>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <KpiStatusBadge status={node.status} />
            <span className="tabular-nums">
              {formatKpi(node.actual)} dari {formatKpi(node.target)} {item.unit}
            </span>
          </div>
        </DialogHeader>
        {node.notes.length > 0 ? (
          <Alert>
            <AlertTitle>Perlu Diperiksa</AlertTitle>
            <AlertDescription>
              {node.notes.map((note) => (
                <p key={note}>{note}</p>
              ))}
            </AlertDescription>
          </Alert>
        ) : null}
        <dl className="grid gap-4 rounded-xl bg-raised p-4 [overflow-wrap:anywhere] sm:grid-cols-2">
          <Text label="PIC">
            {picName(item)}
            {item.pic.id === null ? " (belum terhubung ke akun)" : ""}
          </Text>
          <Text label="Satuan">{item.unit}</Text>
          <div className="flex flex-col gap-4 sm:col-span-2">
            <Text label="Tujuan">{item.objective}</Text>
            <Text label="Sasaran">{item.goal}</Text>
            <Text label="Cara Ukur">{item.measurement}</Text>
          </div>
        </dl>
        <MonthTable node={node} onReport={onReport} />
        {node.children.length > 0 ? (
          <section className="flex flex-col gap-2">
            <h3 className="font-medium text-sm">
              KPI Turunan ({node.children.length})
            </h3>
            <ul className="flex flex-col gap-1">
              {node.children.map((child) => (
                <li key={child.item.id}>
                  <button
                    type="button"
                    className="flex w-full items-start justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-sm outline-none hover:bg-raised focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    onClick={() => onOpen(child.item.id)}
                  >
                    <span className="min-w-0">
                      <span className="line-clamp-2 [overflow-wrap:anywhere]">
                        {child.item.title}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {picName(child.item)}
                      </span>
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {formatKpi(child.actual)} / {formatKpi(child.target)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {onEdit ? (
          <DialogFooter>
            <Button
              variant="outline"
              className="border-border"
              onClick={() => onEdit(item.id)}
            >
              <Pencil />
              Ubah KPI
            </Button>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
