import { todayJakarta } from "@shared/dates";
import { formatTanggal } from "@shared/format";
import {
  type DraftFields,
  type ProjectRecord,
  updateKinds,
} from "@shared/schemas/intelligence";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Inbox,
  ListChecks,
  Pencil,
  RotateCcw,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { activitiesQueryOptions } from "@/lib/activities";
import { activityLabel } from "@/lib/activity-label";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import {
  compactTime,
  intelligenceOptions,
  sourceNames,
  updateTime,
} from "@/lib/intelligence";
import { queryKeys } from "@/lib/query-keys";
import { IconAction } from "./icon-action";
import { QueryError } from "./query-error";
import { Badge } from "./ui/badge";
import { Skeleton } from "./ui/skeleton";
import { UpdateEditor } from "./update-editor";

function isOverdue(item: ProjectRecord) {
  if (!item.deadline) return false;
  if (!item.deadline_time) return item.deadline < todayJakarta();
  return (
    Date.parse(item.deadline + "T" + item.deadline_time + ":00+07:00") <
    Date.now()
  );
}

export function ProjectUpdates({ projectId }: { projectId: string }) {
  const [recordOffset, setRecordOffset] = useState(0);
  const [visible, setVisible] = useState(6);
  const updates = useQuery(
    intelligenceOptions(projectId, { record_offset: String(recordOffset) }),
  );
  const activities = useQuery(
    activitiesQueryOptions({ project_id: projectId }),
  );
  if (updates.isPending || activities.isPending)
    return <Skeleton className="h-48 rounded-xl" />;
  if (updates.isError)
    return (
      <QueryError
        error={updates.error}
        onRetry={() => void updates.refetch()}
      />
    );
  if (activities.isError)
    return (
      <QueryError
        error={activities.error}
        onRetry={() => void activities.refetch()}
      />
    );
  const { items, records, projects } = updates.data;
  const divisions = new Map(
    projects.filter((p) => p.id === projectId).map((p) => [p.tenant_id, p]),
  );
  const pending =
    updates.data.pending_count ??
    items.filter((p) => p.status === "pending" || p.status === "conflict")
      .length;
  const open =
    updates.data.open_records ?? records.filter((r) => r.status === "open");
  const blocked = open.some((r) => r.kind === "blocker");
  const late = open.some((r) => isOverdue(r));
  const openWork = new Set(
    open
      .filter((item) => item.kind === "action" || item.kind === "blocker")
      .map((item) => item.id),
  );
  const timeline = [
    ...(updates.data.timeline_records ?? records)
      .filter((record) => !openWork.has(record.id))
      .map((record) => ({
        time: record.updated_at,
        record,
      })),
    ...(recordOffset === 0 ? activities.data.items : []).map((activity) => ({
      time: activity.updated_at,
      activity,
    })),
  ].sort((a, b) => b.time - a.time);
  const daily = updates.data.daily;
  const extraDeadlines =
    daily?.deadlines.filter((entry) => !openWork.has(entry.id)) ?? [];
  const highlights = daily
    ? [
        daily.activities && `${daily.activities} aktivitas`,
        daily.progress && `${daily.progress} perkembangan`,
        daily.new_blockers && `${daily.new_blockers} kendala baru`,
        daily.resolved_blockers && `${daily.resolved_blockers} kendala selesai`,
      ].filter(Boolean)
    : [];
  const changePage = (offset: number) => {
    setVisible(6);
    setRecordOffset(offset);
  };
  const recordRow = (record: ProjectRecord) => (
    <WorkItem
      key={`${record.id}:${record.version}`}
      item={record}
      editable={!!divisions.get(record.tenant_id)?.can_edit}
      team={
        divisions.size > 1 ? divisions.get(record.tenant_id)?.label : undefined
      }
    />
  );
  return (
    <div className="motion-enter flex min-w-0 flex-col gap-5 text-sm [overflow-wrap:anywhere]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold text-base">Perkembangan</h3>
          {blocked && <Badge variant="destructive">Terhambat</Badge>}
          {late && !blocked && (
            <Badge variant="destructive">Lewat tenggat</Badge>
          )}
        </div>
        <div className="flex items-center gap-1">
          <IconAction asChild variant="outline" label="Buka aktivitas">
            <Link to="/activities" search={{ project_id: projectId }}>
              <ListChecks />
            </Link>
          </IconAction>
          <IconAction
            asChild
            variant="outline"
            className="relative"
            label={
              pending
                ? `Update Inbox, ${pending} perlu ditinjau`
                : "Update Inbox"
            }
          >
            <Link to="/google-import" search={{ project: projectId }}>
              <Inbox />
              {pending > 0 && (
                <span className="absolute -top-1 -right-1 rounded-xs bg-brand px-1.5 font-semibold text-white text-xs tabular-nums">
                  {pending}
                </span>
              )}
            </Link>
          </IconAction>
        </div>
      </div>
      {!!highlights.length && daily && (
        <p className="flex flex-wrap gap-x-3 text-muted-foreground text-xs">
          <strong className="text-foreground">
            {daily.date === todayJakarta()
              ? "Hari ini"
              : formatTanggal(daily.date)}
          </strong>
          {highlights.map((label) => (
            <span key={String(label)}>{label}</span>
          ))}
        </p>
      )}
      {extraDeadlines.length > 0 && (
        <section>
          <h3 className="font-semibold">Tenggat 7 hari ke depan</h3>
          <ul className="divide-y">
            {extraDeadlines.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap justify-between gap-x-2 py-2"
              >
                <span>{item.summary}</span>
                <span className="text-muted-foreground text-xs">
                  {formatTanggal(item.deadline)}{" "}
                  {item.deadline_time && `${item.deadline_time} WIB`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(["blocker", "action"] as const).map((kind) => {
        const work = open
          .filter((r) => r.kind === kind)
          .sort(
            (a, b) =>
              (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") ||
              (a.deadline_time ?? "24:00").localeCompare(
                b.deadline_time ?? "24:00",
              ),
          );
        if (!work.length) return null;
        return (
          <section key={kind}>
            <h3 className="font-semibold">
              {updateKinds[kind]} terbuka ({work.length})
            </h3>
            <ul className="divide-y">{work.map(recordRow)}</ul>
          </section>
        );
      })}
      <section aria-label="Riwayat operasional">
        {!timeline.length &&
          !open.length &&
          !recordOffset &&
          !updates.data.records_has_more && (
            <p className="text-muted-foreground">
              Belum ada aktivitas terkait.
            </p>
          )}
        <ul className="divide-y">
          {timeline.slice(0, visible).map((row) => {
            if ("record" in row) return recordRow(row.record);
            const a = row.activity;
            return (
              <li key={a.id} className="grid min-w-0 gap-1 py-3 first:pt-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-semibold">
                      {a.personnel.short_name}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      {activityLabel(a.type.name)}
                    </span>
                    {divisions.size > 1 && (
                      <span className="text-muted-foreground text-xs">
                        {a.tenant.name}
                      </span>
                    )}
                  </div>
                  <time
                    dateTime={a.date}
                    className="text-muted-foreground text-xs tabular-nums"
                    title={`${sourceNames[a.source]}, ${a.tenant.name}. Diperbarui ${updateTime(row.time)}`}
                  >
                    {formatTanggal(a.date)}
                  </time>
                </div>
                <p className="whitespace-pre-wrap">{a.summary}</p>
              </li>
            );
          })}
        </ul>
        {visible < timeline.length && (
          <button
            type="button"
            className="py-2 font-medium text-primary hover:underline"
            onClick={() => setVisible(visible + 6)}
          >
            Lihat lainnya ({timeline.length - visible})
          </button>
        )}
        {(recordOffset > 0 || updates.data.records_has_more) && (
          <div className="mt-2 flex justify-end gap-2">
            <IconAction
              label="Riwayat sebelumnya"
              variant="outline"
              disabled={recordOffset === 0}
              onClick={() => changePage(Math.max(0, recordOffset - 50))}
            >
              <ChevronLeft />
            </IconAction>
            <IconAction
              label="Riwayat berikutnya"
              variant="outline"
              disabled={!updates.data.records_has_more}
              onClick={() => changePage(recordOffset + 50)}
            >
              <ChevronRight />
            </IconAction>
          </div>
        )}
      </section>
    </div>
  );
}

function WorkItem({
  item,
  editable,
  team,
}: {
  item: ProjectRecord;
  editable: boolean;
  team?: string;
}) {
  const [editing, setEditing] = useState(false);
  const client = useQueryClient();
  const open = item.status === "open";
  const fields = {
    summary: item.summary,
    assignee: item.assignee,
    deadline: item.deadline,
    deadline_time: item.deadline_time,
  };
  const save = useMutation({
    mutationFn: ({
      status,
      data,
    }: {
      status: "open" | "resolved" | "accepted";
      data: Pick<
        DraftFields,
        "summary" | "assignee" | "deadline" | "deadline_time"
      >;
    }) =>
      unwrap(
        api.api.intelligence.record({
          param: { id: item.id },
          json: { ...data, status, version: item.version },
        }),
      ),
    onSuccess: () => {
      setEditing(false);
      toast.success("Item diperbarui.");
    },
    onError: toastApiError,
    onSettled: () =>
      client.invalidateQueries({ queryKey: queryKeys.intelligence.all }),
  });
  const tracked = item.kind === "blocker" || item.kind === "action";
  return (
    <li className="grid min-w-0 gap-2 py-3">
      {editing ? (
        <UpdateEditor
          fixedKind
          pending={save.isPending}
          onCancel={() => setEditing(false)}
          initial={{ ...fields, kind: item.kind, value: null }}
          onSave={({ summary, assignee, deadline, deadline_time }) =>
            save.mutate({
              data: { summary, assignee, deadline, deadline_time },
              status: item.status,
            })
          }
        />
      ) : (
        <div className="flex items-center gap-2">
          <div className="grid min-w-0 flex-1 gap-1">
            <div className="flex flex-wrap items-baseline gap-x-2 text-muted-foreground text-xs">
              {item.kind !== "update" && (!open || !tracked) && (
                <span className="font-semibold text-foreground">
                  {updateKinds[item.kind]}
                  {item.status === "resolved" ? " selesai" : ""}
                </span>
              )}
              {tracked && (
                <span className="font-semibold text-foreground">
                  {item.assignee || "Belum ditugaskan"}
                </span>
              )}
              {team && <span>{team}</span>}
              {item.automatic && <span>Otomatis</span>}
              <span>{sourceNames[item.source]}</span>
              <time className="ml-auto" title={updateTime(item.updated_at)}>
                {compactTime(item.updated_at)}
              </time>
            </div>
            <p className="whitespace-pre-wrap">{item.summary}</p>
            {tracked && item.deadline && (
              <p className="flex flex-wrap gap-x-2 text-muted-foreground text-xs">
                <span>
                  Tenggat {formatTanggal(item.deadline)}{" "}
                  {item.deadline_time && `${item.deadline_time} WIB`}
                </span>
                {open && isOverdue(item) && (
                  <span className="font-medium text-destructive">
                    Terlambat
                  </span>
                )}
              </p>
            )}
          </div>
          {editable && item.automatic && item.kind === "update" && (
            <IconAction
              label="Koreksi perkembangan"
              variant="ghost"
              disabled={save.isPending}
              onClick={() => setEditing(true)}
            >
              <Pencil />
            </IconAction>
          )}
          {editable && tracked && (
            <div className="flex shrink-0 gap-1 [&>button]:size-9">
              <IconAction
                label={open ? "Tandai selesai" : "Buka kembali"}
                variant="outline"
                disabled={save.isPending}
                onClick={() =>
                  save.mutate({
                    status: open ? "resolved" : "open",
                    data: fields,
                  })
                }
              >
                {open ? <Check /> : <RotateCcw />}
              </IconAction>
              <IconAction
                label="Ubah"
                variant="ghost"
                disabled={save.isPending}
                onClick={() => setEditing(true)}
              >
                <Pencil />
              </IconAction>
            </div>
          )}
        </div>
      )}
    </li>
  );
}
