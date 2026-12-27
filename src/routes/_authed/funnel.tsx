import { todayJakarta } from "@shared/dates";
import { DEAL_TYPE_LABELS, DEAL_TYPES } from "@shared/deal-fields";
import { FUNNEL_STATUS_LABELS, FUNNEL_STATUSES } from "@shared/funnel-status";
import {
  PROJECT_FOCUS_LABELS,
  PROJECT_FOCUSES,
  PROJECT_SORTS,
  PROJECT_STATUSES,
  type ProjectStatus,
} from "@shared/schemas/project";
import type { FunnelViewState } from "@shared/schemas/saved-views";
import { STAGE_KEYS, STAGES } from "@shared/stages";
import { TENANT_DIVISIONS } from "@shared/tenant";
import type { ProjectView, RenewalDraft } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ChartPie, Plus, Rows2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { FunnelCharts } from "@/components/funnel-charts";
import { FunnelExportButton } from "@/components/funnel-export-button";
import {
  FunnelFilterBar,
  type FunnelFilterOptions,
  funnelResultScope,
} from "@/components/funnel-filters";
import { FunnelKanban } from "@/components/funnel-kanban";
import { FunnelNextSteps } from "@/components/funnel-next-steps";
import {
  BulkEditBar,
  ColumnChooser,
  type FunnelMode,
  SavedViewsMenu,
  ViewModeToggle,
} from "@/components/funnel-toolbar";
import { IconAction } from "@/components/icon-action";
import { ListPagination } from "@/components/list-pagination";
import { PageHeader } from "@/components/page-header";
import { ProjectDrawer } from "@/components/project-drawer";
import { ProjectFormDialog } from "@/components/project-form";
import { ProjectImportDialog } from "@/components/project-import-dialog";
import { ProjectQuickAddRow } from "@/components/project-quick-add-row";
import {
  compactHiddenColumns,
  ProjectTable,
  TableScrollButtons,
} from "@/components/project-table";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import {
  brandOptions,
  divisionsQueryOptions,
  personnelQueryOptions,
  productsQueryOptions,
} from "@/lib/master-data";
import { canSeeDataOf } from "@/lib/me";
import {
  type FunnelFilters,
  PROJECT_TABS,
  projectsQueryOptions,
  useProjectInlineSave,
} from "@/lib/projects";
import { queryKeys } from "@/lib/query-keys";
import {
  readChartsVisible,
  readHiddenColumns,
  writeChartsVisible,
  writeHiddenColumns,
} from "@/lib/saved-views";
import { nextSearchQuery } from "@/lib/search-sync";
import { creatableTenants } from "@/lib/tenant-create";
import { cn } from "@/lib/utils";

// Semua filter, sort, dan project yang dibuka disimpan di URL.
const searchSchema = z.object({
  tps: z.string().max(64).optional().catch(undefined),
  product: z.string().max(64).optional().catch(undefined),
  division: z.string().max(64).optional().catch(undefined),
  status: z.enum(PROJECT_STATUSES).optional().catch(undefined),
  stage: z.enum(STAGE_KEYS).optional().catch(undefined),
  funnel_status: z.enum(FUNNEL_STATUSES).optional().catch(undefined),
  deal_type: z.enum(DEAL_TYPES).optional().catch(undefined),
  target_quarter: z
    .string()
    .regex(/^\d{4}-Q[1-4]$/)
    .optional()
    .catch(undefined),
  closed_quarter: z
    .string()
    .regex(/^\d{4}-Q[1-4]$/)
    .optional()
    .catch(undefined),
  team: z.enum(TENANT_DIVISIONS).optional().catch(undefined),
  focus: z.enum(PROJECT_FOCUSES).optional().catch(undefined),
  shared: z.literal("1").optional().catch(undefined),
  q: z.string().max(200).optional().catch(undefined),
  sort: z.enum(PROJECT_SORTS).optional().catch(undefined),
  page: z.number().int().min(1).optional().catch(undefined),
  project: z.string().max(64).optional().catch(undefined),
  tab: z.enum(PROJECT_TABS).optional().catch(undefined),
  column: z.enum(FUNNEL_STATUSES).optional().catch(undefined),
  mode: z.enum(["table", "kanban"]).optional().catch(undefined),
});

export const Route = createFileRoute("/_authed/funnel")({
  validateSearch: searchSchema,
  component: FunnelPage,
});

/** Kuartal tahun lalu sampai tahun depan, label gaya sheet PS (Q4-FY26). */
const TARGET_QUARTER_OPTIONS = (() => {
  const year = Number(todayJakarta().slice(0, 4));
  return [year - 1, year, year + 1].flatMap((y) =>
    [1, 2, 3, 4].map((q) => ({
      value: `${y}-Q${q}`,
      label: `Q${q}-FY${String(y % 100).padStart(2, "0")}`,
    })),
  );
})();

const STATUS_LABELS: Record<ProjectStatus, string> = {
  open: "Open",
  closed: "Closed",
  needs_update: "Perlu diupdate",
};

function FunnelPage() {
  const { me } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();

  // `project` hanya mengatur drawer. Tidak ikut ke query daftar.
  const {
    project: openProjectId,
    tab,
    mode: modeParam,
    column,
    ...listSearch
  } = search;
  const [viewport, setViewport] = useState<HTMLElement | null>(null);
  // Objeknya tetap sama selama isinya sama, supaya grafik dan tabel tidak ikut
  // digambar ulang setiap ketikan.
  const listKey = JSON.stringify(listSearch);
  const filters = useMemo<FunnelFilters>(() => JSON.parse(listKey), [listKey]);
  const mode: FunnelMode = modeParam ?? "table";
  const activeColumn = column ?? search.funnel_status ?? FUNNEL_STATUSES[0];
  const [chosenColumns, setHiddenColumnsState] = useState(readHiddenColumns);
  const divisionsInView = TENANT_DIVISIONS.filter((division) =>
    me.tenants.access.some(
      (team) =>
        team.division === division && me.tenants.selected.includes(team.id),
    ),
  );
  const hiddenColumns =
    chosenColumns ??
    compactHiddenColumns(
      search.team ??
        (divisionsInView.length === 1 ? divisionsInView[0] : undefined),
    );
  const setHiddenColumns = (next: string[]) => {
    setHiddenColumnsState(next);
    writeHiddenColumns(next);
  };
  const [chartsVisible, setChartsVisible] = useState(readChartsVisible);
  const toggleCharts = () => {
    setChartsVisible(!chartsVisible);
    writeChartsVisible(!chartsVisible);
  };
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Pilihan bulk edit hanya berlaku untuk daftar yang sedang tampil.
  // biome-ignore lint/correctness/useExhaustiveDependencies: listKey sengaja jadi pemicu reset.
  useEffect(() => setSelected(new Set()), [listKey, mode]);
  const viewState: FunnelViewState = {
    search: Object.fromEntries(
      Object.entries(listSearch).filter(
        ([key, value]) => key !== "page" && value !== undefined,
      ),
    ) as FunnelViewState["search"],
    hidden_columns: hiddenColumns,
    mode,
  };
  const projectsQuery = useQuery(projectsQueryOptions(filters));
  const { data: personnel = [] } = useQuery(personnelQueryOptions(false));
  const { data: products = [] } = useQuery(productsQueryOptions(false));
  const { data: divisions = [] } = useQuery(divisionsQueryOptions);

  const bothDivisions = TENANT_DIVISIONS.every((division) =>
    me.tenants.access.some((team) => team.division === division),
  );

  const filterOptions: FunnelFilterOptions = {
    tps: personnel
      .filter((p) => p.role === "staff" && canSeeDataOf(me, p.id))
      .map((p) => ({ value: p.id, label: p.short_name })),
    product: brandOptions(products, search.product),
    division: divisions.map((d) => ({ value: d.id, label: d.code })),
    stage: STAGES.map((stage) => ({
      value: stage.key,
      label: stage.label,
    })),
    status: PROJECT_STATUSES.map((status) => ({
      value: status,
      label: STATUS_LABELS[status],
    })),
    funnel_status: FUNNEL_STATUSES.map((status) => ({
      value: status,
      label: FUNNEL_STATUS_LABELS[status],
    })),
    deal_type: DEAL_TYPES.map((type) => ({
      value: type,
      label: DEAL_TYPE_LABELS[type],
    })),
    target_quarter: TARGET_QUARTER_OPTIONS,
    closed_quarter: TARGET_QUARTER_OPTIONS.slice(0, 8),
    team: bothDivisions
      ? TENANT_DIVISIONS.map((division) => ({
          value: division,
          label: division.toUpperCase(),
        }))
      : [],
    focus: PROJECT_FOCUSES.map((focus) => ({
      value: focus,
      label: PROJECT_FOCUS_LABELS[focus],
    })),
    shared: [{ value: "1", label: "Deal bersama TPS–PS" }],
  };
  const resultScope = funnelResultScope(filters, filterOptions);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ProjectView | null>(null);
  const [renewal, setRenewal] = useState<RenewalDraft | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const saveInline = useProjectInlineSave();
  const canCreate = creatableTenants(me, "deals").length > 0;
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [deleting, setDeleting] = useState<ProjectView | null>(null);

  // Pencarian customer di-debounce sebelum masuk ke URL.
  const [qInput, setQInput] = useState(search.q ?? "");
  const debouncedQ = useDebouncedValue(qInput.trim(), 300);
  // Tulis kotak cari ke URL hanya saat isinya berubah. Efek ini sengaja tidak
  // bergantung pada `navigate`/`search`: identitas `navigate` berubah setiap
  // pindah halaman, dan dulu efek ikut jalan lalu menavigasi balik ke /funnel
  // sehingga menu lain tidak bisa dibuka.
  const urlQRef = useRef(search.q);
  urlQRef.current = search.q;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  useEffect(() => {
    const update = nextSearchQuery(debouncedQ, urlQRef.current);
    if (!update) return;
    void navigateRef.current({
      to: "/funnel",
      search: (prev) => ({ ...prev, q: update.q, page: undefined }),
      replace: true,
    });
  }, [debouncedQ]);
  useEffect(() => {
    const fromUrl = search.q ?? "";
    setQInput((prev) => (prev.trim() === fromUrl ? prev : fromUrl));
  }, [search.q]);

  const setFilter = useCallback((patch: Partial<FunnelFilters>) => {
    void navigateRef.current({
      search: (prev) => ({
        ...prev,
        ...patch,
        column:
          prev.mode === "kanban"
            ? (prev.column ?? prev.funnel_status ?? FUNNEL_STATUSES[0])
            : undefined,
        page: undefined,
      }),
    });
  }, []);

  const deleteMutation = useMutation({
    mutationFn: (project: ProjectView) =>
      unwrap(api.api.projects[":id"].$delete({ param: { id: project.id } })),
    onSuccess: async () => {
      toast.success("Project dihapus.");
      await queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });
      setDeleting(null);
    },
    onError: (error) => {
      toastApiError(error);
      setDeleting(null);
    },
  });

  const data = projectsQuery.data;
  const page = data?.page ?? 1;
  const pageCount = data
    ? Math.max(1, Math.ceil(data.total / data.page_size))
    : 1;
  const hasFilters =
    search.tps ||
    search.product ||
    search.division ||
    search.status ||
    search.stage ||
    search.funnel_status ||
    search.deal_type ||
    search.target_quarter ||
    search.closed_quarter ||
    search.team ||
    search.focus ||
    search.shared ||
    search.q;

  return (
    // Tinggi minimum: di layar pendek tabel tetap kebagian ruang, halaman yang di-scroll.
    <div
      className={cn(
        "flex flex-col gap-5 lg:h-[calc(100svh-9rem)]",
        chartsVisible ? "lg:min-h-[61rem]" : "lg:min-h-[39rem]",
      )}
    >
      <PageHeader
        title="Funnel"
        actions={
          <>
            <IconAction
              label={chartsVisible ? "Sembunyikan grafik" : "Tampilkan grafik"}
              variant="outline"
              className="border-border aria-pressed:border-primary/40 aria-pressed:text-primary"
              aria-pressed={chartsVisible}
              onClick={toggleCharts}
            >
              <ChartPie className="size-[18px]" />
            </IconAction>
            <FunnelNextSteps
              scope={resultScope}
              filters={filters}
              onOpenDeal={(project) =>
                void navigate({
                  search: (prev) => ({ ...prev, project }),
                  resetScroll: false,
                })
              }
            />
            <FunnelExportButton
              filters={filters}
              scope={resultScope}
              total={projectsQuery.isPlaceholderData ? undefined : data?.total}
              onImport={canCreate ? () => setImportOpen(true) : undefined}
            />
            {canCreate ? (
              <Button
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
              >
                <Plus className="size-5" />
                Tambah project
              </Button>
            ) : null}
          </>
        }
      />

      <div className="flex shrink-0 flex-col gap-3">
        <FunnelFilterBar
          values={search}
          options={filterOptions}
          kanban={mode === "kanban"}
          qInput={qInput}
          onQInputChange={setQInput}
          onFilterChange={setFilter}
          onClearAll={() => {
            setQInput("");
            void navigate({
              search: {
                sort: search.sort,
                mode: modeParam,
                column: mode === "kanban" ? activeColumn : undefined,
              },
            });
          }}
        />
      </div>

      {chartsVisible ? (
        <FunnelCharts
          scope={resultScope}
          filters={filters}
          onFilterChange={setFilter}
        />
      ) : null}

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ViewModeToggle
            value={mode}
            onChange={(next) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  mode: next === "table" ? undefined : next,
                  column: next === "kanban" ? activeColumn : undefined,
                }),
              })
            }
          />
          {mode === "table" && canCreate ? (
            <Button
              variant="outline"
              className="hidden border-border lg:inline-flex"
              aria-expanded={quickAddOpen}
              onClick={() => setQuickAddOpen((open) => !open)}
            >
              {quickAddOpen ? <X /> : <Rows2 />}
              {quickAddOpen ? "Tutup baris baru" : "Tambah baris"}
            </Button>
          ) : null}
        </div>
        <div className="hidden items-center gap-2 lg:flex">
          {mode === "table" ? <TableScrollButtons viewport={viewport} /> : null}
          {mode === "table" ? (
            <ColumnChooser hidden={hiddenColumns} onChange={setHiddenColumns} />
          ) : null}
          <SavedViewsMenu
            current={viewState}
            onApply={(view) => {
              setHiddenColumns(view.state.hidden_columns);
              setQInput(String(view.state.search.q ?? ""));
              void navigate({
                search: {
                  ...(view.state.search as Record<string, string>),
                  mode:
                    view.state.mode === "table" ? undefined : view.state.mode,
                },
              });
            }}
          />
        </div>
      </div>

      {mode === "table" && canCreate && quickAddOpen ? (
        <div className="hidden shrink-0 lg:block">
          <ProjectQuickAddRow
            me={me}
            onClose={() => setQuickAddOpen(false)}
            onOpenFullForm={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          />
        </div>
      ) : null}

      {mode === "kanban" ? (
        <FunnelKanban
          column={activeColumn}
          onColumnChange={(next) =>
            void navigate({ search: (prev) => ({ ...prev, column: next }) })
          }
          filters={filters}
          onOpen={(project) =>
            void navigate({
              search: (prev) => ({ ...prev, project: project.id }),
              resetScroll: false,
            })
          }
        />
      ) : projectsQuery.isPending ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
        </div>
      ) : projectsQuery.isError ? (
        <QueryError
          error={projectsQuery.error}
          onRetry={() => void projectsQuery.refetch()}
        />
      ) : data && data.items.length === 0 ? (
        <EmptyState
          title={
            hasFilters ? "Tidak ada project yang cocok" : "Belum ada project"
          }
          description={
            hasFilters
              ? "Ubah atau reset filter untuk melihat project lain."
              : "Project yang ditangani tim akan muncul di sini."
          }
        />
      ) : data ? (
        <>
          {selected.size > 0 ? (
            <BulkEditBar
              ids={[...selected]}
              onClear={() => setSelected(new Set())}
            />
          ) : null}
          <ProjectTable
            viewportRef={setViewport}
            data={data.items}
            hiddenColumns={hiddenColumns}
            selection={{
              selected,
              onToggle: (id, checked) =>
                setSelected((prev) => {
                  const next = new Set(prev);
                  if (checked) next.add(id);
                  else next.delete(id);
                  return next;
                }),
              onToggleAll: (ids, checked) =>
                setSelected((prev) => {
                  const next = new Set(prev);
                  for (const id of ids) {
                    if (checked) next.add(id);
                    else next.delete(id);
                  }
                  return next;
                }),
            }}
            actions={{
              onOpen: (project) =>
                void navigate({
                  search: (prev) => ({ ...prev, project: project.id }),
                  resetScroll: false,
                }),
              onEdit: (project) => {
                setEditing(project);
                setFormOpen(true);
              },
              onDelete: setDeleting,
              onPatch: saveInline,
            }}
          />
          <ListPagination
            page={page}
            pageCount={pageCount}
            total={data.total}
            noun="project"
            onPage={(next) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  page: next === 1 ? undefined : next,
                }),
              })
            }
          />
        </>
      ) : null}

      <ProjectDrawer
        projectId={formOpen ? null : (openProjectId ?? null)}
        onEdit={(project) => {
          setEditing(project);
          setFormOpen(true);
        }}
        tab={tab ?? "detail"}
        onTabChange={(next) =>
          void navigate({
            search: (prev) => ({
              ...prev,
              tab: next === "detail" ? undefined : next,
            }),
            replace: true,
            resetScroll: false,
          })
        }
        onOpen={(id) =>
          void navigate({
            search: (prev) => ({ ...prev, project: id, tab: undefined }),
            resetScroll: false,
          })
        }
        onEditRenewal={(draft) => {
          void navigate({
            search: (prev) => ({ ...prev, project: undefined, tab: undefined }),
            replace: true,
            resetScroll: false,
          });
          setEditing(null);
          setRenewal(draft);
          setFormOpen(true);
        }}
        onClose={() =>
          void navigate({
            search: (prev) => ({ ...prev, project: undefined, tab: undefined }),
            resetScroll: false,
            replace: true,
          })
        }
      />
      <ProjectImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        me={me}
      />
      <ProjectFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setRenewal(null);
        }}
        project={editing}
        renewal={renewal}
        me={me}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={`Hapus project ${deleting?.customer.name ?? ""}?`}
        description="Project disembunyikan dari Funnel, laporan, dan AI. Jejaknya tetap tercatat di audit."
        confirmLabel="Hapus"
        destructive
        pending={deleteMutation.isPending}
        onConfirm={() => {
          if (deleting) deleteMutation.mutate(deleting);
        }}
      />
    </div>
  );
}
