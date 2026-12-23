import { todayJakarta } from "@shared/dates";
import { formatTanggal } from "@shared/format";
import {
  type DraftFields,
  type ProjectRecord,
  updateKinds,
} from "@shared/schemas/intelligence";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { activitiesQueryOptions } from "@/lib/activities";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import {
  intelligenceOptions,
  sourceNames,
  updateTime,
} from "@/lib/intelligence";
import { queryKeys } from "@/lib/query-keys";
import { QueryError } from "./query-error";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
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
  const timeline = [
    ...(updates.data.timeline_records ?? records).map((record) => ({
      time: record.updated_at,
      record,
    })),
    ...(recordOffset === 0 ? activities.data.items : []).map((activity) => ({
      time: activity.updated_at,
      activity,
    })),
  ].sort((a, b) => b.time - a.time);
  const latest = Math.max(
    updates.data.latest_record_at ?? 0,
    updates.data.latest_activity_at ?? 0,
  );
  const health = blocked
    ? "Terhambat"
    : late
      ? "Melewati tenggat"
      : open.length
        ? "Ada tindak lanjut"
        : latest
          ? "Tidak ada kendala terbuka"
          : "Belum ada update";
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
      {updates.data.daily && (
        <section className="grid gap-2 rounded-lg border p-4">
          <h3 className="font-medium">
            Ringkasan hari ini · {formatTanggal(updates.data.daily.date)}
          </h3>
          <p>
            Aktivitas baru {updates.data.daily.activities} · Perkembangan baru{" "}
            {updates.data.daily.progress}
          </p>
          <p>
            Kendala baru {updates.data.daily.new_blockers} · Kendala selesai{" "}
            {updates.data.daily.resolved_blockers}
          </p>
          <p>
            Tindak lanjut terbuka {updates.data.daily.outstanding_actions} ·
            Perlu ditinjau {updates.data.daily.pending_reviews}
          </p>
          <p className="font-medium">Tenggat 7 hari ke depan</p>
          {updates.data.daily.deadlines.length ? (
            <ul className="list-inside list-disc">
              {updates.data.daily.deadlines.map((item) => (
                <li key={item.id}>
                  {formatTanggal(item.deadline)}
                  {item.deadline_time && " " + item.deadline_time + " WIB"} ·{" "}
                  {item.summary}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">Tidak ada tenggat terdekat.</p>
          )}
        </section>
      )}
      <section className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-medium">Kondisi operasional</h3>
          <Badge variant={blocked || late ? "destructive" : "outline"}>
            {health}
          </Badge>
        </div>
        <p className="text-muted-foreground">
          Pencatatan terakhir · {updateTime(latest || null)}
        </p>
        <Link
          className="text-primary hover:underline"
          to="/google-import"
          search={{ project: projectId }}
        >
          Update Inbox{pending ? ` · ${pending} perlu ditinjau` : ""}
        </Link>
      </section>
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
        return (
          <section key={kind}>
            <h3 className="font-medium">
              {updateKinds[kind]} terbuka ({work.length})
            </h3>
            {!!work.length && (
              <ul className="divide-y">{work.map(recordRow)}</ul>
            )}
          </section>
        );
      })}
      <section>
        <div className="flex flex-wrap justify-between gap-2">
          <h3 className="font-medium">Riwayat operasional</h3>
          <Link
            className="text-primary hover:underline"
            to="/activities"
            search={{ project_id: projectId }}
          >
            Buka aktivitas
          </Link>
        </div>
        {!timeline.length && (
          <p className="mt-2 text-muted-foreground">
            Belum ada update atau aktivitas terkait.
          </p>
        )}
        <ul className="divide-y">
          {timeline.map((row) => {
            if ("record" in row)
              return row.record.status === "open" ? (
                <li className="grid gap-1 py-3" key={row.record.id}>
                  <p className="text-muted-foreground text-xs">
                    {updateTime(row.time)} · {sourceNames[row.record.source]}
                  </p>
                  <p>
                    {updateKinds[row.record.kind]} terbuka ·{" "}
                    {row.record.summary}
                  </p>
                </li>
              ) : (
                recordRow(row.record)
              );
            const a = row.activity;
            return (
              <li key={a.id} className="grid gap-1 py-3">
                <p className="text-muted-foreground text-xs">
                  {updateTime(row.time)} · {sourceNames[a.source]} ·{" "}
                  {a.tenant.name}
                </p>
                <p className="font-medium">
                  {a.type.name} · {a.personnel.short_name} ·{" "}
                  {formatTanggal(a.date)}
                </p>
                <p className="whitespace-pre-wrap">{a.summary}</p>
              </li>
            );
          })}
        </ul>
        <div className="flex gap-2">
          <Button
            variant="outline"
            disabled={recordOffset === 0}
            onClick={() => setRecordOffset(Math.max(0, recordOffset - 50))}
          >
            Sebelumnya
          </Button>
          <Button
            variant="outline"
            disabled={!updates.data.records_has_more}
            onClick={() => setRecordOffset(recordOffset + 50)}
          >
            Berikutnya
          </Button>
        </div>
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
      <p className="text-muted-foreground text-xs">
        {updateTime(item.updated_at)} · {sourceNames[item.source]}
        {item.automatic && " · Otomatis"}
        {team && ` · ${team}`}
      </p>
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
        <>
          <p className="whitespace-pre-wrap">
            {!open && (
              <strong className="font-medium">
                {updateKinds[item.kind]}
                {item.status === "resolved" ? " selesai" : ""} ·{" "}
              </strong>
            )}
            {item.summary}
          </p>
          {tracked && (
            <p className="text-muted-foreground text-xs">
              {item.assignee ?? "Belum ditugaskan"} ·{" "}
              {item.deadline
                ? `Tenggat ${formatTanggal(item.deadline)}${item.deadline_time ? " " + item.deadline_time + " WIB" : ""}`
                : "Tanpa tenggat"}
              {open && isOverdue(item) && (
                <span className="text-destructive"> · Terlambat</span>
              )}
            </p>
          )}
          {editable && item.automatic && item.kind === "update" && (
            <Button
              size="sm"
              variant="ghost"
              disabled={save.isPending}
              onClick={() => setEditing(true)}
            >
              Koreksi perkembangan
            </Button>
          )}
          {editable && tracked && (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={save.isPending}
                onClick={() =>
                  save.mutate({
                    status: open ? "resolved" : "open",
                    data: fields,
                  })
                }
              >
                {open ? "Tandai selesai" : "Buka kembali"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={save.isPending}
                onClick={() => setEditing(true)}
              >
                Ubah
              </Button>
            </div>
          )}
        </>
      )}
    </li>
  );
}
