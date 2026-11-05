import { formatTanggal } from "@shared/format";
import {
  ACTIVITY_LIST_LIMIT,
  ACTIVITY_TYPE_LABELS,
  ACTIVITY_TYPES,
} from "@shared/schemas/activity";
import type { ActivityView } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { z } from "zod";
import {
  ActivityDeleteDialog,
  ActivityEditDialog,
} from "@/components/activity-edit-dialog";
import { ActivityQuickAdd } from "@/components/activity-quick-add";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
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
import { activitiesQueryOptions } from "@/lib/activities";
import { personnelQueryOptions } from "@/lib/master-data";
import { projectsQueryOptions } from "@/lib/projects";

/** Filter di URL. Nilai kosong atau `all` berarti tanpa filter. */
const searchSchema = z.object({
  tps: z.string().optional(),
  type: z.enum(ACTIVITY_TYPES).optional(),
  project: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});

const ALL = "all";

export const Route = createFileRoute("/_authed/activities")({
  validateSearch: searchSchema,
  component: ActivitiesPage,
});

function ActivitiesPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [editing, setEditing] = useState<ActivityView | null>(null);
  const [deleting, setDeleting] = useState<ActivityView | null>(null);

  const activities = useQuery(activitiesQueryOptions(search));
  const personnel = useQuery(personnelQueryOptions(false));
  const projects = useQuery(
    projectsQueryOptions({ sort: "customer_asc", page_size: 100 }),
  );

  const setFilter = (key: keyof typeof search, value: string) => {
    navigate({
      search: (prev) => ({
        ...prev,
        [key]: value === ALL || value === "" ? undefined : value,
      }),
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Aktivitas"
        description="Aktivitas harian TPS dan bukti pendukungnya."
        actions={
          <Button size="sm" onClick={() => setQuickAddOpen(true)}>
            <Plus />
            Catat aktivitas
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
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
              {(personnel.data ?? []).map((person) => (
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
              {ACTIVITY_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {ACTIVITY_TYPE_LABELS[type]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterField>

        <FilterField label="Project">
          <Select
            value={search.project ?? ALL}
            onValueChange={(value) => setFilter("project", value)}
          >
            <SelectTrigger aria-label="Filter project" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Semua project</SelectItem>
              {(projects.data?.items ?? []).map((project) => (
                <SelectItem key={project.id} value={project.id}>
                  {project.customer.name}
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

      {activities.isPending ? <Skeleton className="h-64" /> : null}
      {activities.isError ? (
        <QueryError
          error={activities.error}
          onRetry={() => void activities.refetch()}
        />
      ) : null}

      {activities.isSuccess ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tanggal</TableHead>
              <TableHead>TPS</TableHead>
              <TableHead>Tipe</TableHead>
              <TableHead>Project</TableHead>
              <TableHead>Ringkasan</TableHead>
              <TableHead>Bukti</TableHead>
              <TableHead className="w-24" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {(activities.data?.items ?? []).map((activity) => (
              <TableRow key={activity.id}>
                <TableCell className="tabular-nums">
                  {formatTanggal(activity.date)}
                </TableCell>
                <TableCell>
                  {activity.personnel.short_name}
                  {activity.source === "ai" ? (
                    <span className="ml-1 text-muted-foreground text-xs">
                      AI
                    </span>
                  ) : null}
                </TableCell>
                <TableCell>{ACTIVITY_TYPE_LABELS[activity.type]}</TableCell>
                <TableCell>{activity.project?.customer_name ?? "—"}</TableCell>
                <TableCell className="max-w-md whitespace-pre-wrap">
                  {activity.summary}
                </TableCell>
                <TableCell>
                  {activity.evidence.map((item) =>
                    item.url ? (
                      <a
                        key={item.id}
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mr-2 text-primary underline underline-offset-2"
                      >
                        Buka
                      </a>
                    ) : null,
                  )}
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
      ) : null}

      {activities.isSuccess &&
      activities.data.items.length >= ACTIVITY_LIST_LIMIT ? (
        <p className="text-muted-foreground text-sm">
          Menampilkan {ACTIVITY_LIST_LIMIT} aktivitas terbaru. Persempit filter
          tanggal untuk melihat data yang lebih lama.
        </p>
      ) : null}

      {activities.isSuccess && activities.data.items.length === 0 ? (
        <EmptyState
          title="Belum ada aktivitas dengan filter ini."
          description="Hapus filter atau catat aktivitas baru dari drawer project."
        />
      ) : null}

      <Dialog open={quickAddOpen} onOpenChange={setQuickAddOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Catat aktivitas</DialogTitle>
            <DialogDescription>
              Aktivitas tercatat atas nama Anda, atau personnel yang Anda pilih.
            </DialogDescription>
          </DialogHeader>
          <ActivityQuickAdd onDone={() => setQuickAddOpen(false)} />
        </DialogContent>
      </Dialog>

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
