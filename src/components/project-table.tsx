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
import { FunnelStatusBadge, SharedDealBadge } from "./funnel-status-badge";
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
      cell: ({ row }) => (
        <ProjectActionsMenu project={row.original} actions={actions} />
      ),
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
    helper.accessor("funnel_status", {
      header: "Status",
      cell: (info) => (
        <span className="flex flex-wrap items-center gap-1">
          <FunnelStatusBadge status={info.getValue()} />
          <SharedDealBadge project={info.row.original} />
        </span>
      ),
    }),
  ]);
}

/** Menu Edit/Hapus project; hanya untuk yang diizinkan (server tetap menegakkan). */
function ProjectActionsMenu({
  project,
  actions,
  align = "start",
}: {
  project: ProjectView;
  actions: ProjectTableActions;
  align?: "start" | "end";
}) {
  if (!project.can_edit) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 shrink-0"
          aria-label={`Aksi untuk ${project.customer.name}`}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align}>
        <DropdownMenuItem onSelect={() => actions.onEdit(project)}>
          Edit
        </DropdownMenuItem>
        {project.can_delete ? (
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => actions.onDelete(project)}
          >
            Hapus
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Funnel di layar kecil: satu kartu per project dengan data yang paling sering
 * dicek (stage, nilai, aging). Detail lengkap ada di drawer project.
 */
function ProjectCardList({
  data,
  actions,
  showTenant,
}: {
  data: ProjectView[];
  actions: ProjectTableActions;
  showTenant: boolean;
}) {
  return (
    <ul className="flex flex-col gap-2 lg:hidden">
      {data.map((project) => (
        <li key={project.id} className="rounded-2xl bg-card p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <Button
                variant="link"
                className="block h-auto max-w-full truncate p-0 text-left font-medium text-base"
                onClick={() => actions.onOpen(project)}
              >
                {project.customer.name}
              </Button>
              <p className="truncate text-muted-foreground text-xs">
                {project.owner.short_name}
                {showTenant ? ` · ${project.tenant.name}` : ""}
                {project.sales_division
                  ? ` · ${project.sales_division.code}`
                  : ""}
              </p>
            </div>
            <ProjectActionsMenu
              project={project}
              actions={actions}
              align="end"
            />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <StageChip stage={project.current_stage} />
            <FunnelStatusBadge status={project.funnel_status} />
            <SharedDealBadge project={project} />
            {project.products.map((product) => (
              <ProductBadge
                key={product.id}
                name={product.name}
                color={product.color}
                active={product.active}
              />
            ))}
            {project.is_bundle ? <BundleBadge /> : null}
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <div>
              <dt className="text-muted-foreground text-xs">Deal Value</dt>
              <dd className="tabular-nums">
                {formatDealValue(project.deal_value, project.deal_currency)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-xs">Last Update</dt>
              <dd className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                <span className="whitespace-nowrap">
                  {formatTanggal(project.last_update)}
                </span>
                <AgingCell
                  value={project.days_since_update}
                  flag={project.is_stale}
                />
              </dd>
            </div>
          </dl>
        </li>
      ))}
    </ul>
  );
}

/** Tabel Funnel (TanStack Table). Data sudah dipaginasi server. Header dan kolom Aksi, TPS, Customer, Produk sticky di md ke atas; container ini yang scroll. Di bawah lg diganti kartu. */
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
    <>
      <ProjectCardList data={data} actions={actions} showTenant={multiTenant} />
      <div className="hidden min-h-0 flex-1 overflow-auto rounded-xl bg-card px-2 pb-2 lg:block">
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
    </>
  );
}
