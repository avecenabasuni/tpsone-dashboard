import { todayJakarta } from "@shared/dates";
import { formatTanggal } from "@shared/format";
import { ACTIVITY_LIST_LIMIT } from "@shared/schemas/activity";
import type { ActivityView } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { z } from "zod";
import {
  ActivityDeleteDialog,
  ActivityEditDialog,
} from "@/components/activity-edit-dialog";
import { ActivityQuickAdd } from "@/components/activity-quick-add";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { FormDialog } from "@/components/form-dialog";
import { IconAction } from "@/components/icon-action";
import {
  DateEditor,
  EditableCell,
  SelectEditor,
  TextEditor,
} from "@/components/inline-edit";
import { ListPagination, PagedResults } from "@/components/list-pagination";
import { PageHeader } from "@/components/page-header";
import { activityProjectOptions } from "@/components/project-select";
import { QueryError } from "@/components/query-error";
import { RecordSearch } from "@/components/record-search";
import { Button } from "@/components/ui/button";
import {
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ListSkeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useMultiTenant } from "@/hooks/use-multi-tenant";
import { useWideScreen } from "@/hooks/use-wide-screen";
import {
  activitiesQueryOptions,
  activityTypesQueryOptions,
  useActivityInlineSave,
} from "@/lib/activities";
import { activityLabel } from "@/lib/activity-label";
import { sourceNames } from "@/lib/intelligence";
import { personnelQueryOptions } from "@/lib/master-data";
import { canSeeDataOf } from "@/lib/me";
import { creatableTenants } from "@/lib/tenant-create";

/** Filter di URL. Nilai kosong atau `all` berarti tanpa filter. */
const PAGE_SIZE = 20;
const searchSchema = z.object({
  q: z.string().trim().min(1).max(200).optional().catch(undefined),
  batch: z
    .number()
    .int()
    .positive()
    .max(Math.floor(2147483647 / ACTIVITY_LIST_LIMIT))
    .optional()
    .catch(undefined),
  page: z.number().int().positive().optional().catch(undefined),
  project_id: z.string().max(64).optional(),
  tps: z.string().optional(),
  type: z.string().max(64).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});

const ALL = "all";

export const Route = createFileRoute("/_authed/activities")({
  validateSearch: searchSchema,
  component: ActivitiesPage,
});

function ActivitySummary({ text }: { text: string }) {
  const id = useId();
  const paragraph = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  useLayoutEffect(() => {
    const el = paragraph.current;
    if (!el || expanded) return;
    const measure = () => setOverflowing(el.scrollHeight > el.clientHeight + 1);
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(el);
    return () => observer.disconnect();
  }, [expanded]);
  return (
    <>
      <p
        ref={paragraph}
        id={id}
        className={`mt-2 whitespace-pre-wrap text-sm ${expanded ? "" : "line-clamp-4"}`}
      >
        {text}
      </p>
      {overflowing ? (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={id}
          className="mt-1 min-h-8 cursor-pointer font-medium text-activity text-xs hover:underline"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Ringkas" : "Baca selengkapnya"}
        </button>
      ) : null}
    </>
  );
}

function ActivityProjectLink({ activity }: { activity: ActivityView }) {
  return activity.project_id ? (
    <Link
      to="/funnel"
      search={{ project: activity.project_id }}
      className="max-lg:flex max-lg:min-h-11 max-lg:items-center lg:block text-activity text-sm underline-offset-4 hover:underline [overflow-wrap:anywhere]"
    >
      {activity.project_name ?? "Buka project"}
    </Link>
  ) : null;
}

function ActivitiesPage() {
  const { me } = Route.useRouteContext();
  const multiTenant = useMultiTenant();
  const wide = useWideScreen();
  const { page: requestedPage = 1, batch = 0, ...search } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [savingActivity, setSavingActivity] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const draft = useRef<(() => boolean) | null>(null);
  const [editing, setEditing] = useState<ActivityView | null>(null);
  const [deleting, setDeleting] = useState<ActivityView | null>(null);

  const offset = batch * ACTIVITY_LIST_LIMIT;
  const activities = useQuery(
    activitiesQueryOptions(
      offset ? { ...search, offset: String(offset) } : search,
    ),
  );
  const changeBatch = (next: number) =>
    void navigate({
      search: { ...search, batch: next || undefined },
    });
  const items = activities.data?.items ?? [];
  const filteredProject = items.find(
    (item) => item.project_id === search.project_id,
  )?.project_name;
  const projects = useQuery({
    ...activityProjectOptions(),
    enabled: !!search.project_id && activities.isSuccess && !filteredProject,
  });
  const project = projects.data?.projects.find(
    (p) => p.id === search.project_id,
  );
  const filtered = Object.values(search).some(Boolean);
  const hasBatches =
    activities.isSuccess && (batch > 0 || activities.data.has_more);
  const pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const page = Math.min(requestedPage, pageCount);
  const visible = items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const personnel = useQuery(personnelQueryOptions(false));
  const types = useQuery(activityTypesQueryOptions);
  const saveInline = useActivityInlineSave();
  const [addRowOpen, setAddRowOpen] = useState(false);
  const [addRowDirty, setAddRowDirty] = useState(false);
  const [confirmCloseAddRow, setConfirmCloseAddRow] = useState(false);
  const closeAddRow = () => {
    setAddRowOpen(false);
    setAddRowDirty(false);
    setConfirmCloseAddRow(false);
  };
  const canCreate = creatableTenants(me, "can_create").length > 0;

  const setFilter = (key: keyof typeof search, value: string) => {
    navigate({
      replace: key === "q",
      resetScroll: false,
      search: (prev) => ({
        ...prev,
        page: undefined,
        batch: undefined,
        [key]:
          (key !== "q" && value === ALL) || value === "" ? undefined : value,
      }),
    });
  };

  return (
    <div className="page-stack">
      <PageHeader
        title="Aktivitas"
        actions={
          canCreate ? (
            <Button
              aria-label="Catat aktivitas"
              className="max-sm:size-10 max-sm:p-0"
              onClick={() => setQuickAddOpen(true)}
            >
              <Plus className="size-5" />
              <span className="hidden sm:inline">Catat aktivitas</span>
            </Button>
          ) : null
        }
      />

      <RecordSearch
        failed={activities.isError}
        total={activities.data?.items.length}
        range={hasBatches ? "" : undefined}
        value={search.q}
        label="Cari aktivitas"
        apply={(next) => setFilter("q", next)}
        reset={() => void navigate({ search: {} })}
        fields={[
          {
            label: "Anggota Tim",
            value: search.tps,
            onChange: (next) => setFilter("tps", next),
            allLabel: "Semua anggota",
            options: (personnel.data ?? [])
              .filter((person) => canSeeDataOf(me, person.id))
              .map((person) => ({
                value: person.id,
                label: person.short_name,
              })),
          },
          {
            label: "Tipe",
            value: search.type,
            onChange: (next) => setFilter("type", next),
            allLabel: "Semua tipe",
            options: (types.data ?? []).map((type) => ({
              value: type.id,
              label: activityLabel(type.name),
            })),
          },
          {
            label: "Dari",
            value: search.from,
            onChange: (next) => setFilter("from", next),
            type: "date",
          },
          {
            label: "Sampai",
            value: search.to,
            onChange: (next) => setFilter("to", next),
            type: "date",
          },
        ]}
      />
      {search.project_id && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="min-w-0 flex-1 basis-60 text-sm [overflow-wrap:anywhere]">
            <p className="font-semibold">Project</p>
            <p>
              {filteredProject ||
                project?.label ||
                (activities.isPending ||
                (activities.isSuccess && projects.isPending)
                  ? "Memuat project…"
                  : "Nama project tidak tersedia")}
            </p>
          </div>
          <Button
            className="self-start"
            variant="outline"
            onClick={() => setFilter("project_id", "")}
          >
            Tampilkan semua project
          </Button>
        </div>
      )}
      {batch > 0 && activities.isPending && (
        <div aria-hidden="true" className="h-11 sm:h-8" />
      )}
      {batch > 0 && activities.isSuccess && (
        <div className="flex lg:justify-end">
          <Button
            variant="outline"
            className="max-sm:min-h-11"
            size="sm"
            onClick={() => changeBatch(batch - 1)}
          >
            Lebih baru
          </Button>
        </div>
      )}
      {activities.isPending ? <ListSkeleton kind="aktivitas" /> : null}
      {activities.isError ? (
        <QueryError
          error={activities.error}
          onRetry={() => void activities.refetch()}
        />
      ) : null}

      {items.length > 0 && (
        <PagedResults
          page={page}
          size={PAGE_SIZE}
          total={items.length}
          noun={hasBatches ? "aktivitas dalam rentang ini" : "aktivitas"}
        >
          {activities.data && !wide ? (
            <ul className="flex flex-col gap-2 lg:hidden">
              {visible.map((activity) => (
                <li
                  key={activity.id}
                  className="record-card [overflow-wrap:anywhere]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {activityLabel(activity.type.name)}
                      </p>
                      <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground text-xs tabular-nums">
                        <span>{formatTanggal(activity.date)}</span>
                        <span>{activity.personnel.short_name}</span>
                        {activity.source !== "manual" ? (
                          <span>{sourceNames[activity.source]}</span>
                        ) : null}
                        {multiTenant ? (
                          <span>{activity.tenant.name}</span>
                        ) : null}
                      </p>
                    </div>
                    {activity.can_edit ? (
                      <div className="-mt-1 -mr-2 flex shrink-0 gap-1">
                        <IconAction
                          variant="ghost"
                          label="Ubah aktivitas"
                          onClick={() => setEditing(activity)}
                        >
                          <Pencil />
                        </IconAction>
                        <IconAction
                          variant="ghost"
                          label="Hapus aktivitas"
                          onClick={() => setDeleting(activity)}
                        >
                          <Trash2 />
                        </IconAction>
                      </div>
                    ) : null}
                  </div>
                  <ActivityProjectLink activity={activity} />
                  {activity.summary ? (
                    <ActivitySummary
                      key={activity.summary}
                      text={activity.summary}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}

          {activities.data && wide ? (
            <div className="hidden rounded-xl table-surface px-2 pb-2 lg:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tanggal</TableHead>
                    {multiTenant ? <TableHead>Tim</TableHead> : null}
                    <TableHead>Anggota Tim</TableHead>
                    <TableHead>Tipe</TableHead>
                    <TableHead>Ringkasan</TableHead>
                    <TableHead className="w-24" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.map((activity) => (
                    <TableRow key={activity.id}>
                      <TableCell className="tabular-nums">
                        <EditableCell<string | null>
                          label="Tanggal"
                          disabled={!activity.can_edit}
                          className="min-w-32"
                          value={activity.date}
                          renderDisplay={(v) => (v ? formatTanggal(v) : "—")}
                          renderEditor={(props) => (
                            <DateEditor {...props} max={todayJakarta()} />
                          )}
                          onSave={(v) =>
                            v
                              ? saveInline(activity, { date: v })
                              : Promise.resolve()
                          }
                        />
                      </TableCell>
                      {multiTenant ? (
                        <TableCell>{activity.tenant.name}</TableCell>
                      ) : null}
                      <TableCell>
                        {activity.personnel.short_name}
                        {activity.source !== "manual" ? (
                          <span className="ml-1 text-muted-foreground text-xs">
                            {sourceNames[activity.source]}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <EditableCell<string>
                          label="Tipe"
                          disabled={!activity.can_edit || !types.data}
                          className="min-w-36"
                          value={activity.type.id}
                          renderDisplay={(v) =>
                            activityLabel(
                              types.data?.find((t) => t.id === v)?.name ??
                                activity.type.name,
                            )
                          }
                          renderEditor={(props) => (
                            <SelectEditor
                              {...props}
                              options={(types.data ?? []).map((t) => ({
                                value: t.id,
                                label: activityLabel(t.name),
                              }))}
                            />
                          )}
                          onSave={(v) => saveInline(activity, { type_id: v })}
                        />
                      </TableCell>
                      <TableCell className="max-w-md whitespace-pre-wrap">
                        <ActivityProjectLink activity={activity} />
                        <EditableCell<string | null>
                          label="Ringkasan"
                          disabled={!activity.can_edit}
                          value={activity.summary}
                          renderDisplay={(v) => v || "—"}
                          renderEditor={(props) => (
                            <TextEditor {...props} multiline maxLength={2000} />
                          )}
                          onSave={(v) =>
                            v?.trim()
                              ? saveInline(activity, { summary: v })
                              : Promise.reject(
                                  new Error("Ringkasan wajib diisi."),
                                )
                          }
                        />
                      </TableCell>
                      <TableCell>
                        {activity.can_edit ? (
                          <div className="flex justify-end gap-1">
                            <IconAction
                              variant="ghost"
                              label="Ubah aktivitas"
                              onClick={() => setEditing(activity)}
                            >
                              <Pencil />
                            </IconAction>
                            <IconAction
                              variant="ghost"
                              label="Hapus aktivitas"
                              onClick={() => setDeleting(activity)}
                            >
                              <Trash2 />
                            </IconAction>
                          </div>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {canCreate ? (
                addRowOpen ? (
                  <div className="mt-2">
                    <ActivityQuickAdd
                      projectId={search.project_id}
                      onDirtyChange={setAddRowDirty}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="mt-1"
                      onClick={() =>
                        addRowDirty
                          ? setConfirmCloseAddRow(true)
                          : closeAddRow()
                      }
                    >
                      Tutup
                    </Button>
                    <ConfirmDialog
                      open={confirmCloseAddRow}
                      onOpenChange={setConfirmCloseAddRow}
                      title="Buang isian aktivitas?"
                      description="Aktivitas yang belum disimpan akan hilang."
                      confirmLabel="Buang"
                      destructive
                      onConfirm={closeAddRow}
                    />
                  </div>
                ) : (
                  <IconAction
                    label="Tambah baris aktivitas"
                    variant="ghost"
                    className="mt-1 text-muted-foreground"
                    onClick={() => setAddRowOpen(true)}
                  >
                    <Plus />
                  </IconAction>
                )
              ) : null}
            </div>
          ) : null}
        </PagedResults>
      )}
      {pageCount > 1 || activities.data?.has_more ? (
        <ListPagination
          onNextBatch={
            activities.data?.has_more ? () => changeBatch(batch + 1) : undefined
          }
          page={page}
          pageCount={pageCount}
          showTotal={!hasBatches}
          total={items.length}
          noun={hasBatches ? "aktivitas dalam rentang ini" : "aktivitas"}
          onPage={(next) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                page: next === 1 ? undefined : next,
              }),
              resetScroll: false,
            })
          }
        />
      ) : null}

      {batch === 0 && activities.isSuccess && items.length === 0 ? (
        <EmptyState
          action={
            filtered ? (
              <Button
                variant="outline"
                onClick={() => void navigate({ search: {} })}
              >
                Reset filter
              </Button>
            ) : undefined
          }
          title={
            filtered ? "Tidak ada aktivitas yang cocok" : "Belum ada aktivitas"
          }
          description={
            filtered
              ? "Coba kata kunci lain atau reset filter."
              : canCreate
                ? "Catat aktivitas pertama untuk memulai laporan."
                : "Aktivitas akan muncul setelah dicatat oleh anggota tim."
          }
        />
      ) : null}

      <FormDialog
        open={quickAddOpen}
        pending={savingActivity}
        onOpenChange={setQuickAddOpen}
        dirty={() => draft.current?.() ?? false}
        className="sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>Catat aktivitas</DialogTitle>
          <DialogDescription className="sr-only">
            Catat pekerjaan dan tautkan ke project jika perlu.
          </DialogDescription>
        </DialogHeader>
        <ActivityQuickAdd
          projectId={search.project_id}
          onDone={() => setQuickAddOpen(false)}
          onPendingChange={setSavingActivity}
          draftRef={draft}
        />
      </FormDialog>

      {editing ? (
        <ActivityEditDialog
          activity={editing}
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
        />
      ) : null}

      {deleting ? (
        <ActivityDeleteDialog
          activity={deleting}
          onClose={() => setDeleting(null)}
        />
      ) : null}
    </div>
  );
}
