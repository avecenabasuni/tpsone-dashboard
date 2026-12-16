import { BANT_LEGEND } from "@shared/bant";
import { formatDealValue, formatTanggal } from "@shared/format";
import { POC_DECISION_LABELS, PRIORITY_LABELS } from "@shared/schemas/project";
import type { ProjectView } from "@shared/types";
import {
  createColumnHelper,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { MoreHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useMultiTenant } from "@/hooks/use-multi-tenant";
import { cn } from "@/lib/utils";
import { AgingCell } from "./aging-cell";
import { PocResultBadge } from "./poc-result-badge";
import { BundleBadge, ProductBadge } from "./product-badge";
import { StageChip } from "./stage-chip";

const features = tableFeatures({
  columnMeta: {} as { className?: string },
});
const helper = createColumnHelper<typeof features, ProjectView>();

function dateOrDash(value: string | null): string {
  return value ? formatTanggal(value) : "—";
}

export type ProjectTableActions = {
  onOpen: (project: ProjectView) => void;
  onEdit: (project: ProjectView) => void;
  onDelete: (project: ProjectView) => void;
};

function buildColumns(actions: ProjectTableActions, showTenant: boolean) {
  return helper.columns([
    helper.display({
      id: "actions",
      header: () => <span className="sr-only">Aksi</span>,
      cell: ({ row }) =>
        // Tombol hanya untuk yang diizinkan; server tetap menegakkan aturan.
        row.original.can_edit ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={`Aksi untuk ${row.original.customer.name}`}
              >
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onSelect={() => actions.onEdit(row.original)}>
                Edit
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => actions.onDelete(row.original)}
              >
                Hapus
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null,
      meta: {
        className:
          "w-12 min-w-12 max-w-12 bg-card transition-colors duration-150 ease-enterprise group-hover/row:bg-raised md:sticky md:left-0 md:z-10",
      },
    }),
    helper.accessor((row) => row.owner.short_name, {
      id: "tps",
      header: "TPS",
      cell: (info) => (
        <span title={info.row.original.owner.full_name}>{info.getValue()}</span>
      ),
      meta: {
        className:
          "w-20 min-w-20 max-w-20 bg-card transition-colors duration-150 ease-enterprise group-hover/row:bg-raised md:sticky md:left-12 md:z-10",
      },
    }),
    helper.accessor((row) => row.customer.name, {
      id: "customer",
      header: "Customer",
      cell: ({ row }) => (
        <Button
          variant="link"
          className="block h-auto max-w-full truncate p-0 font-medium"
          title={row.original.customer.name}
          onClick={() => actions.onOpen(row.original)}
        >
          {row.original.customer.name}
        </Button>
      ),
      meta: {
        className:
          "w-64 min-w-64 max-w-64 bg-card transition-colors duration-150 ease-enterprise group-hover/row:bg-raised md:sticky md:left-32 md:z-10",
      },
    }),
    helper.display({
      id: "products",
      header: "Produk",
      cell: ({ row }) => (
        <div className="flex min-w-40 flex-wrap gap-1">
          {row.original.products.map((product) => (
            <ProductBadge
              key={product.id}
              name={product.name}
              color={product.color}
              active={product.active}
            />
          ))}
          {row.original.is_bundle ? <BundleBadge /> : null}
        </div>
      ),
      meta: {
        className:
          "w-48 min-w-48 max-w-48 bg-card transition-colors duration-150 ease-enterprise group-hover/row:bg-raised md:sticky md:left-96 md:z-10 md:border-r",
      },
    }),
    ...(showTenant
      ? [
          helper.accessor((row) => row.tenant.name, {
            id: "tenant",
            header: "Tim",
            meta: { className: "whitespace-nowrap" },
          }),
        ]
      : []),
    helper.accessor((row) => row.sales_person?.name ?? "—", {
      id: "sales",
      header: "Sales",
    }),
    helper.accessor((row) => row.sales_division?.code ?? "—", {
      id: "division",
      header: "Divisi",
    }),
    helper.accessor("deal_value", {
      header: "Deal Value",
      cell: ({ row }) =>
        formatDealValue(row.original.deal_value, row.original.deal_currency),
      meta: { className: "text-right tabular-nums whitespace-nowrap" },
    }),
    helper.accessor("bant_total", {
      header: "BANT",
      cell: ({ row, getValue }) => (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="cursor-help tabular-nums">{getValue()}</span>
          </TooltipTrigger>
          <TooltipContent>
            {BANT_LEGEND.bant_budget.label} {row.original.bant_budget} ·{" "}
            {BANT_LEGEND.bant_authority.label} {row.original.bant_authority} ·{" "}
            {BANT_LEGEND.bant_need.label} {row.original.bant_need} ·{" "}
            {BANT_LEGEND.bant_timeline.label} {row.original.bant_timeline}
          </TooltipContent>
        </Tooltip>
      ),
      meta: { className: "text-right" },
    }),
    helper.accessor("priority", {
      header: "Priority",
      cell: (info) => {
        const value = info.getValue();
        return value ? PRIORITY_LABELS[value] : "—";
      },
    }),
    helper.accessor("poc_decision", {
      header: "POC Decision",
      cell: (info) => {
        const value = info.getValue();
        return value ? POC_DECISION_LABELS[value] : "—";
      },
    }),
    helper.accessor("poc_start", {
      header: "POC Start",
      cell: (info) => dateOrDash(info.getValue()),
      meta: { className: "whitespace-nowrap" },
    }),
    helper.accessor("poc_end", {
      header: "POC End",
      cell: (info) => dateOrDash(info.getValue()),
      meta: { className: "whitespace-nowrap" },
    }),
    helper.accessor("current_stage", {
      header: "Stage",
      cell: (info) => <StageChip stage={info.getValue()} />,
    }),
    helper.accessor("first_activity", {
      header: "First Activity",
      cell: (info) => dateOrDash(info.getValue()),
      meta: { className: "whitespace-nowrap" },
    }),
    helper.accessor("last_update", {
      header: "Last Update",
      cell: (info) => formatTanggal(info.getValue()),
      meta: { className: "whitespace-nowrap" },
    }),
    helper.display({
      id: "days_since_update",
      header: "Days Since Update",
      cell: ({ row }) => (
        <AgingCell
          value={row.original.days_since_update}
          flag={row.original.is_stale}
        />
      ),
      meta: { className: "text-right whitespace-nowrap" },
    }),
    helper.accessor("aging_card", {
      header: "Aging Card",
      cell: (info) => (
        <span className="tabular-nums">{info.getValue()} hari</span>
      ),
      meta: { className: "text-right whitespace-nowrap" },
    }),
    helper.display({
      id: "aging_poc",
      header: "Aging POC",
      cell: ({ row }) => (
        <AgingCell
          value={row.original.aging_poc}
          flag={row.original.is_poc_too_long}
        />
      ),
      meta: { className: "text-right whitespace-nowrap" },
    }),
    helper.accessor("poc_result", {
      header: "Status POC",
      cell: (info) => <PocResultBadge result={info.getValue()} />,
    }),
    helper.accessor("is_closed", {
      header: "Status",
      cell: (info) =>
        info.getValue() ? (
          <Badge variant="outline">Closed</Badge>
        ) : (
          <Badge variant="secondary">Open</Badge>
        ),
    }),
  ]);
}

/** Tabel Funnel (TanStack Table). Data sudah dipaginasi server. Header dan kolom Aksi, TPS, Customer, Produk sticky di md ke atas; container ini yang scroll. */
export function ProjectTable({
  data,
  actions,
}: {
  data: ProjectView[];
  actions: ProjectTableActions;
}) {
  const multiTenant = useMultiTenant();
  const table = useTable({
    features,
    columns: buildColumns(actions, multiTenant),
    data,
    getRowId: (row) => row.id,
  });

  return (
    <div className="min-h-0 flex-1 overflow-auto rounded-xl bg-card px-2 pb-2">
      <table
        data-slot="table"
        className="w-full caption-bottom border-separate border-spacing-0 text-sm"
      >
        <TableHeader className="sticky top-0 z-20 bg-card">
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((header) => (
                <TableHead
                  key={header.id}
                  className={cn(
                    "whitespace-nowrap border-b",
                    header.column.columnDef.meta?.className,
                  )}
                >
                  {header.isPlaceholder ? null : (
                    <table.FlexRender header={header} />
                  )}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => (
            <TableRow key={row.id}>
              {row.getAllCells().map((cell) => (
                <TableCell
                  key={cell.id}
                  className={cn(
                    "border-b",
                    cell.column.columnDef.meta?.className,
                  )}
                >
                  <table.FlexRender cell={cell} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </table>
    </div>
  );
}
