import { formatRupiah, formatTanggal } from "@shared/format";
import { ACTIVITY_TYPE_LABELS } from "@shared/schemas/activity";
import type {
  ActivityView,
  ProjectDetailView,
  ProjectStageView,
} from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import {
  ActivityDeleteDialog,
  ActivityEditDialog,
} from "@/components/activity-edit-dialog";
import { ActivityQuickAdd } from "@/components/activity-quick-add";
import { AgingCell } from "@/components/aging-cell";
import { PocResultBadge } from "@/components/poc-result-badge";
import { BundleBadge, ProductBadge } from "@/components/product-badge";
import { QueryError } from "@/components/query-error";
import { StageChip } from "@/components/stage-chip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { activitiesQueryOptions } from "@/lib/activities";
import { projectDetailQueryOptions } from "@/lib/projects";

/**
 * Detail project dalam panel samping. Dibuka lewat `?project=<id>`. Stage
 * diubah lewat form project, sehingga timeline di sini hanya untuk dibaca.
 * Aktivitas bisa dicatat langsung dari panel ini.
 */
export function ProjectDrawer({
  projectId,
  onClose,
}: {
  projectId: string | null;
  onClose: () => void;
}) {
  return (
    <Sheet
      open={projectId !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {projectId ? (
          <ProjectDrawerBody projectId={projectId} />
        ) : (
          <SheetHeader>
            <SheetTitle>Detail project</SheetTitle>
            <SheetDescription>Memuat data project.</SheetDescription>
          </SheetHeader>
        )}
      </SheetContent>
    </Sheet>
  );
}

function ProjectDrawerBody({ projectId }: { projectId: string }) {
  const query = useQuery(projectDetailQueryOptions(projectId));

  if (query.isPending) {
    return (
      <>
        <SheetHeader>
          <SheetTitle>Detail project</SheetTitle>
          <SheetDescription>Memuat data project.</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-2 px-4">
          <Skeleton className="h-8" />
          <Skeleton className="h-24" />
          <Skeleton className="h-40" />
        </div>
      </>
    );
  }

  if (query.isError) {
    return (
      <>
        <SheetHeader>
          <SheetTitle>Detail project</SheetTitle>
          <SheetDescription>Data tidak dapat dimuat.</SheetDescription>
        </SheetHeader>
        <div className="px-4">
          <QueryError
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        </div>
      </>
    );
  }

  const project = query.data;
  return (
    <>
      <SheetHeader>
        <SheetTitle>{project.customer.name}</SheetTitle>
        <SheetDescription>
          TPS {project.owner.short_name} · {project.owner.full_name}
        </SheetDescription>
      </SheetHeader>
      <div className="flex flex-col gap-6 px-4 pb-6">
        <ProjectSummary project={project} />
        <ProjectTimeline project={project} />
      </div>
    </>
  );
}

function ProjectSummary({ project }: { project: ProjectDetailView }) {
  return (
    <section className="flex flex-col gap-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <StageChip stage={project.current_stage} />
        {project.is_closed ? (
          <Badge variant="outline">Closed</Badge>
        ) : (
          <Badge variant="secondary">Open</Badge>
        )}
        {project.is_bundle ? <BundleBadge /> : null}
      </div>
      <div className="flex flex-wrap gap-1">
        {project.products.map((product) => (
          <ProductBadge
            key={product.id}
            name={product.name}
            color={product.color}
            active={product.active}
          />
        ))}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        <Field label="Deal value">{formatRupiah(project.deal_value_idr)}</Field>
        <Field label="BANT">{project.bant_total}</Field>
        <Field label="Sales">
          {project.sales_person
            ? `${project.sales_person.name}${project.sales_division ? ` · ${project.sales_division.code}` : ""}`
            : "—"}
        </Field>
        <Field label="Last Update">{formatTanggal(project.last_update)}</Field>
        {project.closed_on ? (
          <Field label="Ditutup">{formatTanggal(project.closed_on)}</Field>
        ) : null}
        <Field label="Days Since Update">
          <AgingCell
            value={project.days_since_update}
            flag={project.is_stale}
          />
        </Field>
        <Field label="Aging Card">
          <AgingCell value={project.aging_card} flag={false} />
        </Field>
        <Field label="POC">
          {project.poc_start
            ? `${formatTanggal(project.poc_start)} – ${project.poc_end ? formatTanggal(project.poc_end) : "berjalan"}`
            : "—"}
        </Field>
        <Field label="Aging POC">
          <AgingCell value={project.aging_poc} flag={project.is_poc_too_long} />
        </Field>
        <Field label="Status POC">
          <PocResultBadge result={project.poc_result} />
        </Field>
      </dl>
      {project.notes ? (
        <p className="whitespace-pre-wrap rounded-md border bg-muted/40 p-3">
          {project.notes}
        </p>
      ) : null}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}

type TimelineEntry = { key: string; date: string; node: ReactNode };

/** Stage dan aktivitas project, tanggal terbaru di atas. Stage hanya ditampilkan. */
function ProjectTimeline({ project }: { project: ProjectDetailView }) {
  const [adding, setAdding] = useState(false);
  const activities = useQuery(activitiesQueryOptions({ project: project.id }));

  const entries: TimelineEntry[] = [
    ...project.stages.map((stage) => ({
      key: `stage-${stage.id}`,
      date: stage.date,
      node: <StageEntry stage={stage} />,
    })),
    ...(activities.data?.items ?? []).map((activity) => ({
      key: `activity-${activity.id}`,
      date: activity.date,
      node: <ActivityEntry activity={activity} />,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-medium">Timeline</h3>
        {adding || !project.can_edit ? null : (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <Plus />
            Catat aktivitas
          </Button>
        )}
      </div>

      {adding ? (
        <ActivityQuickAdd
          projectId={project.id}
          onDone={() => setAdding(false)}
        />
      ) : null}

      {activities.isPending ? <Skeleton className="h-20" /> : null}
      {activities.isError ? (
        <QueryError
          error={activities.error}
          onRetry={() => void activities.refetch()}
        />
      ) : null}

      {entries.length === 0 && activities.data ? (
        <p className="text-muted-foreground text-sm">
          Belum ada stage atau aktivitas untuk project ini.
        </p>
      ) : (
        <ol className="flex flex-col gap-2">
          {entries.map((entry) => (
            <li key={entry.key}>{entry.node}</li>
          ))}
        </ol>
      )}
    </section>
  );
}

function StageEntry({ stage }: { stage: ProjectStageView }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-md border p-3">
      <StageChip stage={stage.stage} />
      <span className="text-muted-foreground text-xs tabular-nums">
        {formatTanggal(stage.date)}
      </span>
    </div>
  );
}

function ActivityEntry({ activity }: { activity: ActivityView }) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  return (
    <div className="flex flex-col gap-1 rounded-md border p-3">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium">
          {ACTIVITY_TYPE_LABELS[activity.type]} ·{" "}
          {activity.personnel.short_name}
          {activity.source === "ai" ? " · AI" : ""}
        </span>
        <div className="flex items-center gap-1">
          <span className="text-muted-foreground tabular-nums">
            {formatTanggal(activity.date)}
          </span>
          {activity.can_edit ? (
            <>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Ubah aktivitas"
                onClick={() => setEditing(true)}
              >
                <Pencil />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Hapus aktivitas"
                onClick={() => setDeleting(true)}
              >
                <Trash2 />
              </Button>
            </>
          ) : null}
        </div>
      </div>
      {editing ? (
        <ActivityEditDialog
          activity={activity}
          open
          onOpenChange={(open) => {
            if (!open) setEditing(false);
          }}
        />
      ) : null}
      {deleting ? (
        <ActivityDeleteDialog
          activity={activity}
          onClose={() => setDeleting(false)}
        />
      ) : null}
      <p className="whitespace-pre-wrap text-sm">{activity.summary}</p>
      {activity.evidence.length > 0 ? (
        <ul className="flex flex-col gap-0.5 text-xs">
          {activity.evidence.map((item) =>
            item.url ? (
              <li key={item.id}>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline underline-offset-2"
                >
                  Buka bukti
                </a>
              </li>
            ) : null,
          )}
        </ul>
      ) : null}
    </div>
  );
}
