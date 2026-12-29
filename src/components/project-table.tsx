import { BANT_LEGEND } from "@shared/bant";
import {
  DEAL_REG_MAX,
  DEAL_TYPE_LABELS,
  DEAL_TYPES,
  type DealType,
  DISTRIBUTOR_MAX,
} from "@shared/deal-fields";
import { formatDealValue, formatTanggal } from "@shared/format";
import {
  FUNNEL_STATUS_LABELS,
  FUNNEL_STATUSES,
  type FunnelStatus,
} from "@shared/funnel-status";
import {
  POC_DECISION_LABELS,
  POC_RESULT_LABELS,
  POC_RESULTS,
  type PocResult,
  PRIORITY_LABELS,
  type ProjectUpdateInput,
} from "@shared/schemas/project";
import type { ProjectView } from "@shared/types";
import {
  type ColumnDef,
  createColumnHelper,
  FlexRender,
  type Row,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { IconAction } from "@/components/icon-action";
import { TargetClose } from "@/components/target-close";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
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
import { useWideScreen } from "@/hooks/use-wide-screen";
import { PROJECT_LABELS } from "@/lib/project-labels";
import { funnelText } from "@/lib/status-colors";
import { cn } from "@/lib/utils";
import { AgingCell } from "./aging-cell";
import { FunnelStatusBadge } from "./funnel-status-badge";
import {
  DateEditor,
  EditableCell,
  MoneyEditor,
  type MoneyValue,
  SelectEditor,
  TextEditor,
} from "./inline-edit";
import { PocResultBadge } from "./poc-result-badge";
import { BundleBadge, ProductBadge } from "./product-badge";
import { ProjectOwners } from "./project-owners";
import { StageChip } from "./stage-chip";

const features = tableFeatures({
  columnMeta: {} as { className?: string },
});
const helper = createColumnHelper<typeof features, ProjectView>();

/** Isi PATCH dari satu sel tabel (bagian dari body PATCH project). */
export type ProjectPatch = Partial<ProjectUpdateInput>;

function dateOrDash(value: string | null): string {
  return value ? formatTanggal(value) : "—";
}

export type ProjectTableActions = {
  onOpen: (project: ProjectView) => void;
  onEdit: (project: ProjectView) => void;
  onDelete: (project: ProjectView) => void;
  /** Simpan perubahan satu sel (edit langsung di tabel). */
  onPatch?: (project: ProjectView, patch: ProjectPatch) => Promise<unknown>;
};

const NO_RESULT = "__none__";
const DEAL_TYPE_OPTIONS = [
  { value: NO_RESULT, label: "Belum diisi" },
  ...DEAL_TYPES.map((type) => ({ value: type, label: DEAL_TYPE_LABELS[type] })),
];
const STATUS_OPTIONS = FUNNEL_STATUSES.map((status) => ({
  value: status,
  label: FUNNEL_STATUS_LABELS[status],
}));
const POC_RESULT_OPTIONS = [
  { value: NO_RESULT, label: "Belum ada hasil" },
  ...POC_RESULTS.map((result) => ({
    value: result,
    label: POC_RESULT_LABELS[result],
  })),
];

/** Sel yang bisa diedit bila actor boleh mengubah project dan tabel punya onPatch. */
function editable(actions: ProjectTableActions, project: ProjectView) {
  const patch = actions.onPatch;
  return {
    disabled: !project.can_edit || !patch,
    save: (body: ProjectPatch) =>
      patch ? patch(project, body) : Promise.resolve(),
  };
}

export function ProjectProducts({
  project,
  inline,
}: {
  project: ProjectView;
  inline?: boolean;
}) {
  const [first, ...others] = project.products;
  if (!first) return null;
  if (inline && others.length) {
    return (
      <details className="w-full">
        <summary
          className="min-h-11 cursor-pointer py-2.5 text-primary text-sm wrap-anywhere"
          aria-label={`Lihat semua produk ${project.customer.name} (${project.products.length})`}
        >
          {first.name} +{others.length}
        </summary>
        <div className="flex flex-col items-start gap-2 py-1">
          {project.is_bundle && <BundleBadge />}
          {project.products.map((product) => (
            <ProductBadge
              key={product.id}
              name={product.name}
              color={product.color}
              active={product.active}
              className="max-w-full whitespace-normal wrap-anywhere"
            />
          ))}
        </div>
      </details>
    );
  }
  return (
    <div className="flex min-w-0 items-center gap-1">
      <ProductBadge
        name={first.name}
        color={first.color}
        active={first.active}
        className="min-w-0 shrink truncate"
      />
      {others.length > 0 ? (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="min-h-8 shrink-0 rounded-md px-1 font-medium text-primary text-xs underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Lihat semua produk ${project.customer.name} (${project.products.length})`}
            >
              +{others.length}
            </button>
          </PopoverTrigger>
          <PopoverContent
            aria-label={`Produk ${project.customer.name}`}
            className="flex max-h-64 flex-col items-start gap-2 overflow-y-auto"
          >
            {project.is_bundle ? <BundleBadge /> : null}
            {project.products.map((product) => (
              <ProductBadge
                key={product.id}
                name={product.name}
                color={product.color}
                active={product.active}
                className="max-w-full shrink-0 whitespace-normal wrap-anywhere"
              />
            ))}
          </PopoverContent>
        </Popover>
      ) : project.is_bundle ? (
        <BundleBadge />
      ) : null}
    </div>
  );
}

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
          "w-12 min-w-12 max-w-12 table-sticky md:sticky md:left-0 md:z-10",
      },
    }),
    helper.display({
      id: "owners",
      header: "PIC",
      cell: ({ row }) => <ProjectOwners project={row.original} stacked />,
      meta: {
        className:
          "w-32 min-w-32 max-w-32 table-sticky md:sticky md:left-12 md:z-10",
      },
    }),
    helper.accessor((row) => row.customer.name, {
      id: "customer",
      header: "Customer",
      cell: ({ row }) => (
        <Button
          variant="link"
          className="block h-auto max-w-full truncate p-0 text-left font-medium underline decoration-primary/35 hover:decoration-primary"
          title={row.original.project_name ?? row.original.customer.name}
          data-open-project
          onClick={() => actions.onOpen(row.original)}
        >
          {row.original.customer.name}
          {row.original.project_name && (
            <span className="block truncate text-muted-foreground text-xs">
              {row.original.project_name}
            </span>
          )}
        </Button>
      ),
      meta: {
        className:
          "w-52 min-w-52 max-w-52 table-sticky @[48rem]/funnel:sticky @[48rem]/funnel:left-44 @[48rem]/funnel:z-10",
      },
    }),
    helper.display({
      id: "products",
      header: "Produk",
      cell: ({ row }) => <ProjectProducts project={row.original} />,
      meta: {
        className:
          "funnel-products w-48 min-w-48 max-w-48 table-sticky @[68rem]/funnel:sticky @[68rem]/funnel:left-96 @[68rem]/funnel:z-10 @[68rem]/funnel:border-r",
      },
    }),
    helper.accessor("current_stage", {
      header: "Stage",
      cell: (info) => <StageChip stage={info.getValue()} />,
    }),
    helper.accessor("funnel_status", {
      header: "Status",
      cell: ({ row }) => {
        const project = row.original;
        const cell = editable(actions, project);
        return (
          <EditableCell<string>
            label={PROJECT_LABELS.funnel_status}
            disabled={cell.disabled}
            className="w-auto"
            value={project.funnel_status}
            renderDisplay={(v) => (
              <FunnelStatusBadge status={v as FunnelStatus} />
            )}
            renderEditor={(props) => (
              <SelectEditor {...props} options={STATUS_OPTIONS} />
            )}
            onSave={(v) => cell.save({ funnel_status: v as FunnelStatus })}
          />
        );
      },
    }),
    helper.accessor("deal_value", {
      header: PROJECT_LABELS.deal_value,
      cell: ({ row }) => {
        const project = row.original;
        const cell = editable(actions, project);
        return (
          <EditableCell<MoneyValue>
            label={PROJECT_LABELS.deal_value}
            disabled={cell.disabled}
            className="min-w-40 text-right"
            value={{
              amount: project.deal_value,
              currency: project.deal_currency,
            }}
            renderDisplay={(v) => formatDealValue(v.amount, v.currency)}
            renderEditor={(props) => <MoneyEditor {...props} />}
            onSave={(v) =>
              cell.save({ deal_value: v.amount, deal_currency: v.currency })
            }
          />
        );
      },
      meta: { className: "text-right tabular-nums whitespace-nowrap" },
    }),
    ...(showTenant
      ? [
          helper.accessor(
            (row) => row.divisions.map((d) => d.tenant.name).join(", "),
            {
              id: "tenant",
              header: "Tim",
              meta: { className: "whitespace-nowrap" },
            },
          ),
        ]
      : []),
    helper.accessor((row) => row.sales_person?.name ?? "—", {
      id: "sales",
      header: "Sales",
    }),
    helper.accessor((row) => row.sales_division?.code ?? "—", {
      id: "division",
      header: PROJECT_LABELS.sales_division_id,
    }),
    helper.accessor("deal_type", {
      header: PROJECT_LABELS.deal_type,
      cell: ({ row }) => {
        const project = row.original;
        const cell = editable(actions, project);
        return (
          <EditableCell<string>
            label={PROJECT_LABELS.deal_type}
            disabled={cell.disabled}
            className="min-w-24"
            value={project.deal_type ?? NO_RESULT}
            renderDisplay={(v) =>
              v === NO_RESULT ? "—" : DEAL_TYPE_LABELS[v as DealType]
            }
            renderEditor={(props) => (
              <SelectEditor {...props} options={DEAL_TYPE_OPTIONS} />
            )}
            onSave={(v) =>
              cell.save({
                deal_type: v === NO_RESULT ? null : (v as DealType),
              })
            }
          />
        );
      },
    }),
    helper.accessor("target_close_month", {
      header: PROJECT_LABELS.target_close_month,
      cell: ({ row }) => {
        const project = row.original;
        const cell = editable(actions, project);
        return (
          <EditableCell<string | null>
            label={PROJECT_LABELS.target_close_month}
            disabled={cell.disabled}
            className="min-w-32"
            value={project.target_close_month}
            renderDisplay={(v) => (v ? <TargetClose value={v} /> : "—")}
            renderEditor={(props) => (
              <div className="flex items-center gap-1.5">
                <DateEditor {...props} type="month" nullable />
                {props.value && <TargetClose value={props.value} quarterOnly />}
              </div>
            )}
            onSave={(v) => cell.save({ target_close_month: v })}
          />
        );
      },
    }),
    helper.accessor("distributor", {
      header: "Distributor",
      cell: ({ row }) => {
        const project = row.original;
        const cell = editable(actions, project);
        return (
          <EditableCell<string | null>
            label="Distributor"
            disabled={cell.disabled}
            className="min-w-32"
            value={project.distributor}
            renderDisplay={(v) => v ?? "—"}
            renderEditor={(props) => (
              <TextEditor {...props} nullable maxLength={DISTRIBUTOR_MAX} />
            )}
            onSave={(v) => cell.save({ distributor: v })}
          />
        );
      },
    }),
    helper.accessor("deal_reg", {
      header: PROJECT_LABELS.deal_reg,
      cell: ({ row }) => {
        const project = row.original;
        const cell = editable(actions, project);
        return (
          <EditableCell<string | null>
            label={PROJECT_LABELS.deal_reg}
            disabled={cell.disabled}
            className="min-w-24"
            value={project.deal_reg}
            renderDisplay={(v) => v ?? "—"}
            renderEditor={(props) => (
              <TextEditor {...props} nullable maxLength={DEAL_REG_MAX} />
            )}
            onSave={(v) => cell.save({ deal_reg: v })}
          />
        );
      },
    }),
    helper.accessor("license_end", {
      header: PROJECT_LABELS.license_end,
      cell: ({ row }) => {
        const project = row.original;
        const cell = editable(actions, project);
        return (
          <EditableCell<string | null>
            label={PROJECT_LABELS.license_end}
            disabled={cell.disabled}
            className="min-w-32"
            value={project.license_end ?? null}
            renderDisplay={(v) => (
              <span className="whitespace-nowrap tabular-nums">
                {dateOrDash(v)}
              </span>
            )}
            renderEditor={(props) => (
              <DateEditor {...props} type="date" nullable />
            )}
            onSave={(v) => cell.save({ license_end: v })}
          />
        );
      },
    }),
    helper.accessor("bant_total", {
      header: "BANT",
      cell: ({ row, getValue }) => (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="cursor-help tabular-nums">{getValue()}</span>
          </TooltipTrigger>
          <TooltipContent>
            {(
              [
                "bant_budget",
                "bant_authority",
                "bant_need",
                "bant_timeline",
              ] as const
            ).map((key) => (
              <span key={key} className="flex justify-between gap-3">
                <span>{BANT_LEGEND[key].label}</span>
                <span>{row.original[key]}</span>
              </span>
            ))}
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
      cell: ({ row }) => {
        const project = row.original;
        const cell = editable(actions, project);
        return (
          <EditableCell<string | null>
            label="POC Start"
            disabled={cell.disabled}
            className="min-w-32"
            value={project.poc_start}
            renderDisplay={dateOrDash}
            renderEditor={(props) => <DateEditor {...props} nullable />}
            onSave={(value) => cell.save({ poc_start: value })}
          />
        );
      },
      meta: { className: "whitespace-nowrap" },
    }),
    helper.accessor("poc_end", {
      header: "POC End",
      cell: ({ row }) => {
        const project = row.original;
        const cell = editable(actions, project);
        return (
          <EditableCell<string | null>
            label="POC End"
            disabled={cell.disabled}
            className="min-w-32"
            value={project.poc_end}
            renderDisplay={dateOrDash}
            renderEditor={(props) => <DateEditor {...props} nullable />}
            onSave={(value) => cell.save({ poc_end: value })}
          />
        );
      },
      meta: { className: "whitespace-nowrap" },
    }),
    helper.accessor("first_activity", {
      header: "First Activity",
      cell: (info) => dateOrDash(info.getValue()),
      meta: { className: "whitespace-nowrap" },
    }),
    helper.accessor("last_update", {
      header: PROJECT_LABELS.last_update,
      cell: (info) => formatTanggal(info.getValue()),
      meta: { className: "whitespace-nowrap" },
    }),
    helper.display({
      id: "days_since_update",
      header: PROJECT_LABELS.days_since_update,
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
      header: PROJECT_LABELS.poc_result,
      cell: ({ row }) => {
        const project = row.original;
        const cell = editable(actions, project);
        return (
          <EditableCell<string>
            label={PROJECT_LABELS.poc_result}
            disabled={cell.disabled}
            className="min-w-36"
            value={project.poc_result ?? NO_RESULT}
            renderDisplay={(v) => (
              <PocResultBadge
                result={v === NO_RESULT ? null : (v as PocResult)}
              />
            )}
            renderEditor={(props) => (
              <SelectEditor {...props} options={POC_RESULT_OPTIONS} />
            )}
            onSave={(v) =>
              cell.save({
                poc_result: v === NO_RESULT ? null : (v as PocResult),
              })
            }
          />
        );
      },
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
        <IconAction
          variant="ghost"
          size="icon-sm"
          label={`Aksi untuk ${project.customer.name}`}
        >
          <MoreHorizontal />
        </IconAction>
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
const ProjectCardList = memo(function ProjectCardList({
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
        <li
          key={project.id}
          className="relative isolate record-card [overflow-wrap:anywhere]"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <button
                type="button"
                className="flex cursor-pointer items-center gap-1 text-left font-medium text-base text-primary after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
                onClick={() => actions.onOpen(project)}
              >
                <span>
                  {project.customer.name}
                  {project.project_name && (
                    <span className="block text-foreground text-sm">
                      {project.project_name}
                    </span>
                  )}
                </span>
                <ChevronRight className="size-4 shrink-0" aria-hidden />
              </button>
            </div>
            {project.can_edit ? (
              <div className="relative z-10">
                <ProjectActionsMenu
                  project={project}
                  actions={actions}
                  align="end"
                />
              </div>
            ) : null}
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
            {" "}
            {project.products.length > 0 ? (
              <span className="text-sm">
                {project.products
                  .map((product) =>
                    product.active
                      ? product.name
                      : `${product.name} (nonaktif)`,
                  )
                  .join(", ")}
              </span>
            ) : null}
            {project.is_bundle ? (
              <span className="text-muted-foreground text-xs">Bundle</span>
            ) : null}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {project.current_stage ? (
              <StageChip stage={project.current_stage} />
            ) : null}
            {!(
              project.current_stage === "close_won" &&
              project.funnel_status === "won"
            ) &&
            !(
              project.current_stage === "close_lost" &&
              project.funnel_status === "lost"
            ) ? (
              <span
                className={cn("text-xs", funnelText[project.funnel_status])}
              >
                {FUNNEL_STATUS_LABELS[project.funnel_status]}
              </span>
            ) : null}
          </div>

          <div className="mt-3">
            <ProjectOwners project={project} card showTenant={showTenant} />
            {project.sales_division && (
              <p className="mt-1 text-xs text-muted-foreground">
                {PROJECT_LABELS.sales_division_id}{" "}
                <span className="font-medium text-foreground">
                  {project.sales_division.code}
                </span>
              </p>
            )}
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t pt-3 text-sm [&>div]:min-w-0 [&_dd]:font-medium">
            <div>
              <dt className="text-muted-foreground text-xs">
                {PROJECT_LABELS.deal_value}
              </dt>
              <dd className="tabular-nums">
                {formatDealValue(project.deal_value, project.deal_currency)}
              </dd>
            </div>

            <div>
              <dt className="text-muted-foreground text-xs">
                {PROJECT_LABELS.target_close_month}
              </dt>
              <dd className="tabular-nums">
                {project.target_close_month ? (
                  <TargetClose value={project.target_close_month} />
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-xs">
                {PROJECT_LABELS.deal_type}
              </dt>
              <dd>
                {project.deal_type ? DEAL_TYPE_LABELS[project.deal_type] : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-xs">
                {PROJECT_LABELS.last_update}
              </dt>
              <dd className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                <span>{formatTanggal(project.last_update)}</span>
                {project.is_stale ? (
                  <AgingCell value={project.days_since_update} flag />
                ) : null}
              </dd>
            </div>
          </dl>
        </li>
      ))}
    </ul>
  );
});

/** Kolom centang untuk bulk edit. Membaca seleksi lewat ref (kolom tetap stabil). */
function selectColumn(
  selectionRef: { current: ProjectSelection | undefined },
  editableRef: { current: string[] },
) {
  return helper.display({
    id: "select",
    header: () => {
      const selection = selectionRef.current;
      const editable = editableRef.current;
      const all =
        editable.length > 0 &&
        editable.every((id) => selection?.selected.has(id));
      return (
        <Checkbox
          checked={all}
          disabled={editable.length === 0}
          aria-label="Pilih semua deal di halaman ini"
          onCheckedChange={(checked) =>
            selection?.onToggleAll(editable, checked === true)
          }
        />
      );
    },
    cell: ({ row }) => {
      const project = row.original;
      const selection = selectionRef.current;
      return (
        <Checkbox
          checked={selection?.selected.has(project.id) ?? false}
          disabled={!project.can_edit}
          aria-label={`Pilih ${project.customer.name}`}
          onCheckedChange={(checked) =>
            selection?.onToggle(project.id, checked === true)
          }
        />
      );
    },
    meta: {
      className: "w-10 min-w-10 max-w-10",
    },
  });
}

/** Kolom yang bisa disembunyikan lewat pilihan kolom (Aksi/PIC/Customer selalu tampil). */
export const FUNNEL_COLUMN_OPTIONS: { id: string; label: string }[] = [
  { id: "products", label: "Produk" },
  { id: "current_stage", label: "Stage" },
  { id: "deal_value", label: PROJECT_LABELS.deal_value },
  { id: "tenant", label: "Tim" },
  { id: "sales", label: "Sales" },
  { id: "division", label: PROJECT_LABELS.sales_division_id },
  { id: "deal_type", label: PROJECT_LABELS.deal_type },
  { id: "target_close_month", label: PROJECT_LABELS.target_close_month },
  { id: "distributor", label: "Distributor" },
  { id: "deal_reg", label: PROJECT_LABELS.deal_reg },
  { id: "license_end", label: PROJECT_LABELS.license_end },
  { id: "bant_total", label: "BANT" },
  { id: "priority", label: "Priority" },
  { id: "poc_decision", label: "POC Decision" },
  { id: "poc_start", label: "POC Start" },
  { id: "poc_end", label: "POC End" },
  { id: "first_activity", label: "First Activity" },
  { id: "last_update", label: PROJECT_LABELS.last_update },
  { id: "days_since_update", label: PROJECT_LABELS.days_since_update },
  { id: "aging_card", label: "Aging Card" },
  { id: "aging_poc", label: "Aging POC" },
  { id: "poc_result", label: PROJECT_LABELS.poc_result },
  { id: "funnel_status", label: "Status" },
];

export function compactHiddenColumns() {
  const visible = new Set([
    "products",
    "deal_value",
    "target_close_month",
    "funnel_status",
    "current_stage",
    "days_since_update",
    "poc_result",
    "deal_type",
  ]);
  return FUNNEL_COLUMN_OPTIONS.filter(({ id }) => !visible.has(id)).map(
    ({ id }) => id,
  );
}

type ProjectRowProps = {
  row: Row<typeof features, ProjectView>;
  onOpen: ProjectTableActions["onOpen"];
  /** Hanya penanda: baris digambar ulang saat kolom atau centangnya berubah. */
  columns: readonly ColumnDef<typeof features, ProjectView>[];
  checked: boolean;
};

/**
 * Satu baris tabel. Sebaris berisi puluhan sel yang bisa diedit, jadi baris
 * yang datanya tidak berubah tidak ikut digambar ulang saat halaman berubah
 * (mengetik di pencarian, mencentang baris lain, membuka deal).
 */
const ProjectRow = memo(
  function ProjectRow({ row, onOpen }: ProjectRowProps) {
    return (
      <TableRow
        className="cursor-pointer [&_button.cursor-text]:decoration-muted-foreground/50 [&_button.cursor-text]:underline [&_button.cursor-text]:decoration-dotted [&_button.cursor-text]:underline-offset-4"
        onClick={(event) => {
          const target = event.target;
          if (
            !(target instanceof Element) ||
            !event.currentTarget.contains(target) ||
            target.closest(
              "button, a, input, select, textarea, [role=combobox], [data-row-control]",
            ) ||
            window.getSelection()?.type === "Range"
          )
            return;
          event.currentTarget
            .querySelector<HTMLElement>("button[data-open-project]")
            ?.focus({ preventScroll: true });
          onOpen(row.original);
        }}
      >
        {row.getAllCells().map((cell) => (
          <TableCell
            key={cell.id}
            data-row-control={
              cell.column.id === "select" || cell.column.id === "actions"
                ? ""
                : undefined
            }
            className={cn("border-b", cell.column.columnDef.meta?.className)}
          >
            <FlexRender cell={cell} />
          </TableCell>
        ))}
      </TableRow>
    );
  },
  (prev, next) =>
    prev.row.original === next.row.original &&
    prev.columns === next.columns &&
    prev.checked === next.checked,
);

export type ProjectSelection = {
  selected: ReadonlySet<string>;
  onToggle: (id: string, checked: boolean) => void;
  onToggleAll: (ids: string[], checked: boolean) => void;
};

export function TableScrollButtons({
  viewport,
}: {
  viewport: HTMLElement | null;
}) {
  const [edges, setEdges] = useState({ left: true, right: true });
  useEffect(() => {
    if (!viewport) return;
    const sync = () => {
      const left = viewport.scrollLeft <= 1;
      const right =
        viewport.scrollLeft + viewport.clientWidth >= viewport.scrollWidth - 1;
      setEdges((prev) =>
        prev.left === left && prev.right === right ? prev : { left, right },
      );
    };
    const observer = new ResizeObserver(sync);
    observer.observe(viewport);
    if (viewport.firstElementChild)
      observer.observe(viewport.firstElementChild);
    viewport.addEventListener("scroll", sync);
    sync();
    return () => {
      observer.disconnect();
      viewport.removeEventListener("scroll", sync);
    };
  }, [viewport]);
  if (!viewport || (edges.left && edges.right)) return null;
  const move = (direction: number) => {
    const frozen = Array.from(
      viewport.querySelectorAll("thead .table-sticky"),
    ).filter((cell) => getComputedStyle(cell).position === "sticky");
    const last = frozen[frozen.length - 1];
    const width = last
      ? last.getBoundingClientRect().right -
        viewport.getBoundingClientRect().left
      : 0;
    viewport.scrollBy({
      left: direction * Math.max(120, (viewport.clientWidth - width) * 0.8),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  };
  return (
    <>
      <IconAction
        variant="outline"
        label="Geser kolom ke kiri"
        disabled={edges.left}
        onClick={() => move(-1)}
      >
        <ChevronLeft />
      </IconAction>
      <IconAction
        variant="outline"
        label="Geser kolom ke kanan"
        disabled={edges.right}
        onClick={() => move(1)}
      >
        <ChevronRight />
      </IconAction>
    </>
  );
}

export function ProjectTable({
  viewportRef,
  changingPage = false,
  data,
  actions,
  hiddenColumns = [],
  selection,
}: {
  viewportRef?: (element: HTMLElement | null) => void;
  changingPage?: boolean;
  data: ProjectView[];
  actions: ProjectTableActions;
  /** ID kolom yang disembunyikan (lihat FUNNEL_COLUMN_OPTIONS). */
  hiddenColumns?: readonly string[];
  /** Pilih baris untuk bulk edit (hanya deal yang bisa diedit). */
  selection?: ProjectSelection;
}) {
  const multiTenant = useMultiTenant();
  const wide = useWideScreen();
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const editableIds = useMemo(
    () => data.filter((p) => p.can_edit).map((p) => p.id),
    [data],
  );
  const editableRef = useRef(editableIds);
  editableRef.current = editableIds;
  const selectable = selection !== undefined;
  const hiddenKey = hiddenColumns.join(",");
  // Kolom harus stabil: FlexRender memperlakukan fungsi cell sebagai komponen,
  // jadi definisi baru tiap render me-remount semua sel (editor terbuka hilang).
  // actions dibaca lewat ref supaya kolom tidak ikut berubah saat parent render.
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  const hasPatch = actions.onPatch !== undefined;
  const stableActions = useMemo<ProjectTableActions>(
    () => ({
      onOpen: (project) => actionsRef.current.onOpen(project),
      onEdit: (project) => actionsRef.current.onEdit(project),
      onDelete: (project) => actionsRef.current.onDelete(project),
      onPatch: hasPatch
        ? (project, patch) =>
            actionsRef.current.onPatch?.(project, patch) ?? Promise.resolve()
        : undefined,
    }),
    [hasPatch],
  );
  const columns = useMemo(() => {
    const base = buildColumns(stableActions, multiTenant);
    const hidden = new Set(hiddenKey ? hiddenKey.split(",") : []);
    const visible = base.filter((column) => {
      const id =
        (column as { id?: string }).id ??
        (column as { accessorKey?: string }).accessorKey;
      return !id || !hidden.has(id);
    });
    if (!selectable) return visible;
    return [selectColumn(selectionRef, editableRef), ...visible];
  }, [multiTenant, stableActions, hiddenKey, selectable]);
  const table = useTable({
    features,
    columns,
    data,
    getRowId: (row) => row.id,
  });

  if (!wide) {
    return (
      <div className="contents" inert={changingPage}>
        <ProjectCardList
          data={data}
          actions={stableActions}
          showTenant={multiTenant}
        />
      </div>
    );
  }
  return (
    <section
      ref={viewportRef}
      inert={changingPage}
      aria-label="Tabel Project"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: fokus di area gulir memungkinkan navigasi dua arah dengan tombol panah.
      tabIndex={0}
      className="funnel-scroll table-surface hidden min-h-48 flex-1 overflow-auto rounded-xl focus-visible:outline-2 focus-visible:outline-ring lg:block"
    >
      <table
        data-slot="table"
        className="w-full caption-bottom border-separate border-spacing-0 text-sm"
      >
        <TableHeader className="sticky top-0 z-20 bg-card-solid">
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
            <ProjectRow
              key={row.id}
              row={row}
              onOpen={stableActions.onOpen}
              columns={columns}
              checked={selection?.selected.has(row.id) ?? false}
            />
          ))}
        </TableBody>
      </table>
    </section>
  );
}
