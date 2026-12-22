import { todayJakarta } from "@shared/dates";
import { formatTanggal } from "@shared/format";
import { ACTIVITY_LIST_LIMIT } from "@shared/schemas/activity";
import type { ActivityView } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { z } from "zod";
import {
  ActivityDeleteDialog,
  ActivityEditDialog,
} from "@/components/activity-edit-dialog";
import { ActivityQuickAdd } from "@/components/activity-quick-add";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { FormDialog } from "@/components/form-dialog";
import {
  DateEditor,
  EditableCell,
  SelectEditor,
  TextEditor,
} from "@/components/inline-edit";
import { PageHeader } from "@/components/page-header";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import {
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useMultiTenant } from "@/hooks/use-multi-tenant";
import {
  activitiesQueryOptions,
  activityTypesQueryOptions,
  useActivityInlineSave,
} from "@/lib/activities";
import { sourceNames } from "@/lib/intelligence";
import { personnelQueryOptions } from "@/lib/master-data";
import { canSeeDataOf } from "@/lib/me";
import { creatableTenants } from "@/lib/tenant-create";

/** Filter di URL. Nilai kosong atau `all` berarti tanpa filter. */
const searchSchema = z.object({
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

function ActivityProjectLink({ activity }: { activity: ActivityView }) {
  return activity.project_id ? (
    <Link
      to="/funnel"
      search={{ project: activity.project_id }}
      className="block text-primary text-sm underline-offset-4 hover:underline [overflow-wrap:anywhere]"
    >
      {activity.project_name ?? "Buka project"}
    </Link>
  ) : null;
}

function ActivitiesPage() {
  const { me } = Route.useRouteContext();
  const multiTenant = useMultiTenant();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddDirty, setQuickAddDirty] = useState(false);
  const [editing, setEditing] = useState<ActivityView | null>(null);
  const [deleting, setDeleting] = useState<ActivityView | null>(null);

  const activities = useQuery(activitiesQueryOptions(search));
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
      search: (prev) => ({
        ...prev,
        [key]: value === ALL || value === "" ? undefined : value,
      }),
    });
  };

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Catatan kerja"
        title="Aktivitas"
        description={
          me.permissions.projectIntelligence
            ? "Catat pekerjaan harian dan tautkan ke project bila relevan."
            : "Catat pekerjaan harian Anda."
        }
        actions={
          creatableTenants(me, "can_create").length > 0 ? (
            <Button onClick={() => setQuickAddOpen(true)}>
              <Plus />
              Catat aktivitas
            </Button>
          ) : null
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <FilterField label="TPS">
          <Select
            value={search.tps ?? ALL}
            onValueChange={(value) => setFilter("tps", value)}
          >
            <SelectTrigger aria-label="Filter TPS" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Semua TPS</SelectItem>
              {(personnel.data ?? [])
                .filter((person) => canSeeDataOf(me, person.id))
                .map((person) => (
                  <SelectItem key={person.id} value={person.id}>
                    {person.short_name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </FilterField>

        <FilterField label="Tipe">
          <Select
            value={search.type ?? ALL}
            onValueChange={(value) => setFilter("type", value)}
          >
            <SelectTrigger aria-label="Filter tipe" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Semua tipe</SelectItem>
              {(types.data ?? []).map((type) => (
                <SelectItem key={type.id} value={type.id}>
                  {type.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterField>

        <FilterField label="Dari">
          <Input
            type="date"
            aria-label="Dari tanggal"
            value={search.from ?? ""}
            onChange={(event) => setFilter("from", event.target.value)}
          />
        </FilterField>

        <FilterField label="Sampai">
          <Input
            type="date"
            aria-label="Sampai tanggal"
            value={search.to ?? ""}
            onChange={(event) => setFilter("to", event.target.value)}
          />
        </FilterField>
      </div>

      {search.project_id && (
        <Button
          className="self-start"
          variant="outline"
          onClick={() => setFilter("project_id", "")}
        >
          Tampilkan semua project
        </Button>
      )}
      {activities.isPending ? <Skeleton className="h-64 rounded-xl" /> : null}
      {activities.isError ? (
        <QueryError
          error={activities.error}
          onRetry={() => void activities.refetch()}
        />
      ) : null}

      {activities.data ? (
        <ul className="motion-enter flex flex-col gap-2 lg:hidden">
          {activities.data.items.map((activity) => (
            <li key={activity.id} className="rounded-2xl bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium">{activity.type.name}</p>
                  <p className="text-muted-foreground text-xs tabular-nums">
                    {formatTanggal(activity.date)} ·{" "}
                    {activity.personnel.short_name}
                    {activity.source !== "manual"
                      ? ` · ${sourceNames[activity.source]}`
                      : ""}
                    {multiTenant ? ` · ${activity.tenant.name}` : ""}
                  </p>
                </div>
                {activity.can_edit ? (
                  <div className="-mt-1 -mr-2 flex shrink-0 gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Ubah aktivitas"
                      onClick={() => setEditing(activity)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Hapus aktivitas"
                      onClick={() => setDeleting(activity)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ) : null}
              </div>
              <ActivityProjectLink activity={activity} />
              {activity.summary ? (
                <p className="mt-2 line-clamp-4 whitespace-pre-wrap text-sm">
                  {activity.summary}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {activities.data ? (
        <div className="motion-enter hidden rounded-xl bg-card px-2 pb-2 lg:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tanggal</TableHead>
                {multiTenant ? <TableHead>Tim</TableHead> : null}
                <TableHead>TPS</TableHead>
                <TableHead>Tipe</TableHead>
                <TableHead>Ringkasan</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {activities.data.items.map((activity) => (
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
                        types.data?.find((t) => t.id === v)?.name ??
                        activity.type.name
                      }
                      renderEditor={(props) => (
                        <SelectEditor
                          {...props}
                          options={(types.data ?? []).map((t) => ({
                            value: t.id,
                            label: t.name,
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
                          : Promise.reject(new Error("Ringkasan wajib diisi."))
                      }
                    />
                  </TableCell>
                  <TableCell>
                    {activity.can_edit ? (
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Ubah aktivitas"
                          onClick={() => setEditing(activity)}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Hapus aktivitas"
                          onClick={() => setDeleting(activity)}
                        >
                          <Trash2 />
                        </Button>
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
                <ActivityQuickAdd onDirtyChange={setAddRowDirty} />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="mt-1"
                  onClick={() =>
                    addRowDirty ? setConfirmCloseAddRow(true) : closeAddRow()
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
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="mt-1 text-muted-foreground"
                onClick={() => setAddRowOpen(true)}
              >
                <Plus />
                Tambah baris
              </Button>
            )
          ) : null}
        </div>
      ) : null}

      {activities.data &&
      activities.data.items.length >= ACTIVITY_LIST_LIMIT ? (
        <p className="text-muted-foreground text-sm">
          Menampilkan {ACTIVITY_LIST_LIMIT} aktivitas terbaru. Persempit filter
          tanggal untuk melihat data yang lebih lama.
        </p>
      ) : null}

      {activities.data && activities.data.items.length === 0 ? (
        <EmptyState
          title="Belum ada aktivitas dengan filter ini."
          description="Hapus filter atau catat aktivitas baru dengan tombol Catat aktivitas."
        />
      ) : null}

      <FormDialog
        open={quickAddOpen}
        onOpenChange={setQuickAddOpen}
        dirty={quickAddDirty}
        className="sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>Catat aktivitas</DialogTitle>
          <DialogDescription>
            Aktivitas tercatat atas nama Anda atau personnel yang Anda pilih.
          </DialogDescription>
        </DialogHeader>
        <ActivityQuickAdd
          onDone={() => setQuickAddOpen(false)}
          onDirtyChange={setQuickAddDirty}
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

function FilterField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-muted-foreground text-xs">{label}</span>
      {children}
    </div>
  );
}
