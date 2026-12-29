import { formatTanggal } from "@shared/format";

import type { TenantDivision } from "@shared/tenant";
import { Link } from "@tanstack/react-router";
import { Award, Clock, FlaskConical, type LucideIcon } from "lucide-react";
import { ReportCardHeader } from "@/components/report-card-header";
import { Card, CardContent } from "@/components/ui/card";
import type { TaskItem } from "@/lib/dashboard-insights";

const KIND_ICON: Record<TaskItem["kind"], LucideIcon> = {
  stale: Clock,
  poc: FlaskConical,
  cert: Award,
};

/** Batas baris yang ditampilkan; sisanya lewat tautan "Lihat semua". */
export const TASK_LIMIT = 6;

/**
 * Daftar "Yang Perlu Dikerjakan": project tanpa update, POC terlalu lama, dan
 * sertifikat yang segera expired. Baris project membuka drawer project di
 * Funnel; baris sertifikat membuka halaman Sertifikasi.
 */
export function TaskList({
  tasks,
  owner,
  division,
  title = "Yang Perlu Dikerjakan",
  subtitle,
}: {
  tasks: TaskItem[];
  owner?: string;
  division?: TenantDivision;
  title?: string;
  subtitle?: string;
}) {
  const visible = tasks.slice(0, TASK_LIMIT);
  // Tautan Funnel hanya memuat project tanpa update, jadi hitungannya juga.
  const staleCount = tasks.filter((task) => task.kind === "stale").length;
  const staleShown = visible.filter((task) => task.kind === "stale").length;
  return (
    <Card className="min-w-0">
      <ReportCardHeader
        title={title}
        subtitle={
          subtitle ??
          (tasks.length === 0
            ? undefined
            : `${tasks.length} tugas perlu ditindaklanjuti.`)
        }
      />
      <CardContent>
        {tasks.length === 0 ? (
          <p className="rounded-xl bg-raised px-4 py-6 text-center text-muted-foreground text-sm">
            Tidak ada project atau sertifikat yang perlu ditinjau.
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {visible.map((task) => (
              <li key={task.id}>
                <TaskRow task={task} division={division} />
              </li>
            ))}
          </ul>
        )}
        {staleCount > staleShown ? (
          <Link
            to="/funnel"
            search={{ status: "needs_update", tps: owner, team: division }}
            className="mt-3 inline-flex text-muted-foreground text-sm underline-offset-4 hover:text-foreground hover:underline"
          >
            Lihat semua project yang perlu diperbarui ({staleCount})
          </Link>
        ) : null}
      </CardContent>
    </Card>
  );
}

function TaskRow({
  task,
  division,
}: {
  task: TaskItem;
  division?: TenantDivision;
}) {
  const Icon = KIND_ICON[task.kind];
  const content = (
    <>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-raised">
        <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium text-sm">{task.title}</span>
        <span className="truncate text-muted-foreground text-xs">
          {task.meta}
        </span>
      </span>
      <span className="shrink-0 text-right text-sm tabular-nums">
        {task.days !== null ? (
          <>
            <span className="font-medium">{task.days}</span>
            <span className="text-muted-foreground text-xs"> hari</span>
          </>
        ) : task.due ? (
          <span className="text-muted-foreground text-xs">
            {formatTanggal(task.due)}
          </span>
        ) : null}
      </span>
    </>
  );
  const rowClass =
    "flex items-center gap-3 rounded-xl px-2 py-2 transition-colors duration-150 ease-enterprise hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  if (task.projectId) {
    return (
      <Link
        to="/funnel"
        search={{ project: task.projectId, team: division }}
        className={rowClass}
        aria-label={`${task.title}: ${task.meta}${task.days !== null ? `, ${task.days} hari` : ""}`}
      >
        {content}
      </Link>
    );
  }
  return (
    <Link
      to="/certifications"
      search={{ certificate: task.certificateId }}
      className={rowClass}
    >
      {content}
    </Link>
  );
}
