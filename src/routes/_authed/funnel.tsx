import { todayJakarta } from "@shared/dates";
import { DEAL_TYPE_LABELS, DEAL_TYPES } from "@shared/deal-fields";
import { FUNNEL_STATUS_LABELS, FUNNEL_STATUSES } from "@shared/funnel-status";
import {
  PROJECT_SORTS,
  PROJECT_STATUSES,
  type ProjectSort,
  type ProjectStatus,
} from "@shared/schemas/project";
import type { FunnelViewState } from "@shared/schemas/saved-views";
import { STAGE_KEYS, STAGES } from "@shared/stages";
import type { ProjectView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, FileUp, Plus, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { FunnelExportButton } from "@/components/funnel-export-button";
import { FunnelKanban } from "@/components/funnel-kanban";
import {
  BulkEditBar,
  ColumnChooser,
  type FunnelMode,
  SavedViewsMenu,
  ViewModeToggle,
} from "@/components/funnel-toolbar";
import { PageHeader } from "@/components/page-header";
import { ProjectDrawer } from "@/components/project-drawer";
import { ProjectFormDialog } from "@/components/project-form";
import { ProjectImportDialog } from "@/components/project-import-dialog";
import { ProjectQuickAddRow } from "@/components/project-quick-add-row";
import { ProjectTable } from "@/components/project-table";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import {
  divisionsQueryOptions,
  personnelQueryOptions,
  productsQueryOptions,
} from "@/lib/master-data";
import { canSeeDataOf } from "@/lib/me";
import { pageWindow } from "@/lib/page-window";
import {
  type FunnelFilters,
  projectsQueryOptions,
  useProjectInlineSave,
} from "@/lib/projects";
import { queryKeys } from "@/lib/query-keys";
import { readHiddenColumns, writeHiddenColumns } from "@/lib/saved-views";
import { nextSearchQuery } from "@/lib/search-sync";
import { creatableTenants } from "@/lib/tenant-create";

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
  shared: z.literal("1").optional().catch(undefined),
  q: z.string().max(200).optional().catch(undefined),
  sort: z.enum(PROJECT_SORTS).optional().catch(undefined),
  page: z.number().int().min(1).optional().catch(undefined),
  project: z.string().max(64).optional().catch(undefined),
  mode: z.enum(["table", "kanban"]).optional().catch(undefined),
});

export const Route = createFileRoute("/_authed/funnel")({
  validateSearch: searchSchema,
  component: FunnelPage,
});

const ALL = "__all__";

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

const SORT_LABELS: Record<ProjectSort, string> = {
  updated_desc: "Terakhir diubah",
  created_desc: "Terbaru dibuat",
  customer_asc: "Customer A-Z",
  deal_value_idr_desc: "Deal value terbesar (Rp)",
  deal_value_usd_desc: "Deal value terbesar (US$)",
  stale_desc: "Paling lama tidak diupdate",
};

const STATUS_LABELS: Record<ProjectStatus, string> = {
  open: "Open",
  closed: "Closed",
  needs_update: "Perlu diupdate",
};

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <Select
      value={value ?? ALL}
      onValueChange={(next) => onChange(next === ALL ? undefined : next)}
    >
      <SelectTrigger
        className="w-full sm:w-auto sm:min-w-40"
        aria-label={label}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>Semua {label}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function FunnelPage() {
  const { me } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();

  // `project` hanya mengatur drawer. Tidak ikut ke query daftar.
  const { project: openProjectId, mode: modeParam, ...listSearch } = search;
  const filters: FunnelFilters = listSearch;
  const mode: FunnelMode = modeParam ?? "table";
  const [hiddenColumns, setHiddenColumnsState] = useState<string[]>(() =>
    readHiddenColumns(),
  );
  const setHiddenColumns = (next: string[]) => {
    setHiddenColumnsState(next);
    writeHiddenColumns(next);
  };
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Pilihan bulk edit hanya berlaku untuk daftar yang sedang tampil.
  const listKey = JSON.stringify(listSearch);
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

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ProjectView | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const saveInline = useProjectInlineSave();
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

  function setFilter(patch: Partial<FunnelFilters>) {
    void navigate({
      search: (prev) => ({ ...prev, ...patch, page: undefined }),
    });
  }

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
    search.shared ||
    search.q;

  return (
    <div className="flex flex-col gap-6 md:h-[calc(100svh-9rem)]">
      <PageHeader
        eyebrow="Pipeline"
        title="Funnel"
        description="Project yang ditangani tim TPS dan PS."
        actions={
          <div className="flex flex-wrap gap-2">
            <FunnelExportButton
              filters={filters}
              disabled={!data || data.total === 0}
            />
            {creatableTenants(me, "can_create").length > 0 ? (
              <>
                <Button
                  variant="outline"
                  className="border-border"
                  onClick={() => setImportOpen(true)}
                >
                  <FileUp />
                  Import
                </Button>
                <Button
                  onClick={() => {
                    setEditing(null);
                    setFormOpen(true);
                  }}
                >
                  <Plus />
                  Tambah project
                </Button>
              </>
            ) : null}
          </div>
        }
      />

      <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <div className="relative col-span-2 w-full sm:max-w-64">
          <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Cari customer..."
            value={qInput}
            onChange={(event) => setQInput(event.target.value)}
            aria-label="Cari customer"
          />
        </div>
        <FilterSelect
          label="TPS"
          value={search.tps}
          onChange={(tps) => setFilter({ tps })}
          options={personnel
            .filter((p) => p.role === "staff" && canSeeDataOf(me, p.id))
            .map((p) => ({ value: p.id, label: p.short_name }))}
        />
        <FilterSelect
          label="produk"
          value={search.product}
          onChange={(product) => setFilter({ product })}
          options={products.map((p) => ({ value: p.id, label: p.name }))}
        />
        <FilterSelect
          label="divisi"
          value={search.division}
          onChange={(division) => setFilter({ division })}
          options={divisions.map((d) => ({ value: d.id, label: d.code }))}
        />
        <FilterSelect
          label="stage"
          value={search.stage}
          onChange={(stage) =>
            setFilter({ stage: stage as FunnelFilters["stage"] })
          }
          options={STAGES.map((stage) => ({
            value: stage.key,
            label: stage.label,
          }))}
        />
        <FilterSelect
          label="status"
          value={search.status}
          onChange={(status) =>
            setFilter({ status: status as FunnelFilters["status"] })
          }
          options={PROJECT_STATUSES.map((status) => ({
            value: status,
            label: STATUS_LABELS[status],
          }))}
        />
        <FilterSelect
          label="funnel"
          value={search.funnel_status}
          onChange={(value) =>
            setFilter({
              funnel_status: value as FunnelFilters["funnel_status"],
            })
          }
          options={FUNNEL_STATUSES.map((status) => ({
            value: status,
            label: FUNNEL_STATUS_LABELS[status],
          }))}
        />
        <FilterSelect
          label="jenis deal"
          value={search.deal_type}
          onChange={(value) =>
            setFilter({ deal_type: value as FunnelFilters["deal_type"] })
          }
          options={DEAL_TYPES.map((type) => ({
            value: type,
            label: DEAL_TYPE_LABELS[type],
          }))}
        />
        <FilterSelect
          label="kuartal"
          value={search.target_quarter}
          onChange={(target_quarter) => setFilter({ target_quarter })}
          options={TARGET_QUARTER_OPTIONS}
        />
        <FilterSelect
          label="deal"
          value={search.shared}
          onChange={(value) =>
            setFilter({ shared: value === "1" ? "1" : undefined })
          }
          options={[{ value: "1", label: "Deal bersama TPS–PS" }]}
        />
        <Select
          value={search.sort ?? "updated_desc"}
          onValueChange={(sort) =>
            setFilter({
              sort: sort === "updated_desc" ? undefined : (sort as ProjectSort),
            })
          }
        >
          <SelectTrigger className="w-full sm:w-48" aria-label="Urutkan">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PROJECT_SORTS.map((sort) => (
              <SelectItem key={sort} value={sort}>
                {SORT_LABELS[sort]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {hasFilters ? (
          <Button
            variant="ghost"
            size="sm"
            className="col-span-2 justify-self-start"
            onClick={() => {
              setQInput("");
              void navigate({ search: { sort: search.sort } });
            }}
          >
            Reset filter
          </Button>
        ) : null}
      </div>

      <div className="hidden shrink-0 items-center justify-between gap-2 lg:flex">
        <ViewModeToggle
          value={mode}
          onChange={(next) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                mode: next === "table" ? undefined : next,
              }),
            })
          }
        />
        <div className="flex items-center gap-2">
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

      {mode === "kanban" ? (
        <FunnelKanban
          filters={filters}
          onOpen={(project) =>
            void navigate({
              search: (prev) => ({ ...prev, project: project.id }),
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
              : "Tambahkan project pertama dengan tombol Tambah project."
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
                }),
              onEdit: (project) => {
                setEditing(project);
                setFormOpen(true);
              },
              onDelete: setDeleting,
              onPatch: saveInline,
            }}
          />
          {creatableTenants(me, "can_create").length > 0 ? (
            <div className="hidden lg:flex lg:flex-col">
              <ProjectQuickAddRow
                me={me}
                onOpenFullForm={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
              />
            </div>
          ) : null}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-muted-foreground">
              {pageCount <= 1
                ? `${data.total} project`
                : `${data.total} project · halaman ${page} dari ${pageCount}`}
            </span>
            {pageCount > 1 ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() =>
                    void navigate({
                      search: (prev) => ({
                        ...prev,
                        page: page - 1 > 1 ? page - 1 : undefined,
                      }),
                    })
                  }
                >
                  <ChevronLeft />
                  Sebelumnya
                </Button>
                {pageWindow(page, pageCount).map((item, index) =>
                  item === "ellipsis" ? (
                    <span
                      // biome-ignore lint/suspicious/noArrayIndexKey: posisi ellipsis ditentukan pageWindow dan tidak punya identitas lain.
                      key={`ellipsis-${index}`}
                      className="px-1 text-muted-foreground"
                    >
                      …
                    </span>
                  ) : (
                    <Button
                      key={`page-${item}`}
                      size="sm"
                      variant={item === page ? "default" : "outline"}
                      aria-current={item === page ? "page" : undefined}
                      onClick={() =>
                        void navigate({
                          search: (prev) => ({
                            ...prev,
                            page: item > 1 ? item : undefined,
                          }),
                        })
                      }
                    >
                      {item}
                    </Button>
                  ),
                )}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= pageCount}
                  onClick={() =>
                    void navigate({
                      search: (prev) => ({ ...prev, page: page + 1 }),
                    })
                  }
                >
                  Berikutnya
                  <ChevronRight />
                </Button>
              </div>
            ) : null}
          </div>
        </>
      ) : null}

      <ProjectDrawer
        projectId={openProjectId ?? null}
        onOpen={(id) =>
          void navigate({ search: (prev) => ({ ...prev, project: id }) })
        }
        onClose={() =>
          void navigate({
            search: (prev) => ({ ...prev, project: undefined }),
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
        onOpenChange={setFormOpen}
        project={editing}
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
