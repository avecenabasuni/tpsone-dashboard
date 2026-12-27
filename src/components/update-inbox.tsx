import { toJakartaDate } from "@shared/dates";
import { formatTanggal } from "@shared/format";
import {
  type DraftFields,
  type ProjectOption,
  type ProjectRecord,
  type Proposal,
  type ReviewUpdate,
  updateKinds,
  updateSources,
  updateStatuses,
} from "@shared/schemas/intelligence";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleOff,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { activityTypesQueryOptions } from "@/lib/activities";
import { activityLabel } from "@/lib/activity-label";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import {
  compactTime,
  intelligenceOptions,
  refreshProjectData,
  updateTime,
} from "@/lib/intelligence";
import { queryKeys } from "@/lib/query-keys";
import { ConfirmDialog } from "./confirm-dialog";
import { EmptyState } from "./empty-state";
import { IconAction } from "./icon-action";
import { InboxAvatar, InboxPanel, InboxStatus } from "./inbox-ui";
import { ProjectSelect } from "./project-select";
import { QueryError } from "./query-error";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Skeleton } from "./ui/skeleton";
import { displayValue, UpdateEditor, UpdateSelect } from "./update-editor";

const reasons: Record<string, string> = {
  project_conflict:
    "Percakapan menyebut customer lain. Pastikan project sesuai sebelum menyetujui.",
  sender: "Pengirim belum terverifikasi untuk pemilik project ini.",
  unverified: "Bukti belum cocok dengan rutinitas yang disetujui.",
  contradiction: "Informasi bertentangan atau project telah berubah.",
  historical: "Bukti historis. Periksa kondisi terbaru.",
  duplicate: "Kemungkinan duplikat.",
  resolution: "Periksa item yang akan diselesaikan.",
  work_change: "Periksa perubahan atau duplikat pekerjaan yang ada.",
  validation: "Pencatatan otomatis tertahan oleh validasi.",
  funnel: "Perubahan funnel perlu persetujuan.",
  review: "Perlu peninjauan.",
};

export function UpdateInbox() {
  const navigate = useNavigate({ from: "/google-import" });
  const {
    project = "",
    source = "all",
    kind = "all",
    status = "active",
    offset = 0,
  } = useSearch({ from: "/_authed/google-import" });
  function change(next: {
    project?: string;
    source?: string;
    status?: string;
    kind?: string;
    offset?: number;
  }) {
    void navigate({
      search: (prev) => ({ ...prev, offset: undefined, ...next }),
    });
  }
  function reset(project?: string) {
    change({ project, source: undefined, status: undefined, kind: undefined });
  }
  const [adding, setAdding] = useState(false);
  const query = useQuery(
    intelligenceOptions(project || undefined, {
      status,
      source,
      kind,
      offset: String(offset),
    }),
  );
  if (query.isError)
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  if (query.isPending) return <Skeleton className="h-56 rounded-2xl" />;
  const { items, projects, records } = query.data;
  const hasFilters =
    !!project || status !== "active" || source !== "all" || kind !== "all";
  const byId = new Map(projects.map((p) => [scopeKey(p), p]));
  const unique = new Map<string, ProjectOption>();
  for (const p of projects) {
    const existing = unique.get(p.id);
    unique.set(
      p.id,
      existing ? { ...p, label: `${existing.label} / ${p.label}` } : p,
    );
  }
  const editable = projects.filter(
    (p) => p.can_edit && (!project || p.id === project),
  );
  return (
    <div className="motion-enter flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="grid min-w-0 basis-full grid-cols-2 gap-2 lg:flex-1 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <ProjectSelect
            projects={[...unique.values()]}
            label="Filter project"
            empty="Semua project"
            value={project}
            onChange={(id) => {
              setAdding(false);
              change({ project: id || undefined });
            }}
          />

          <UpdateSelect
            label="Filter sumber"
            options={{ all: "Semua sumber", ...updateSources }}
            value={source}
            onChange={(value) => {
              change({ source: value === "all" ? undefined : value });
            }}
          />

          <UpdateSelect
            label="Filter status"
            options={{
              active: "Perlu ditinjau",
              all: "Semua status",
              reconcile: "Perlu rekonsiliasi",
              automatic: "Riwayat otomatis",
              ...updateStatuses,
            }}
            value={status}
            onChange={(value) => {
              change({ status: value === "active" ? undefined : value });
            }}
          />

          <UpdateSelect
            label="Filter jenis"
            options={{ all: "Semua jenis", ...updateKinds }}
            value={kind}
            onChange={(value) => {
              change({ kind: value === "all" ? undefined : value });
            }}
          />
        </div>
        <span className="sr-only" aria-live="polite">
          {items.length} usulan ditampilkan
        </span>
        <div className="ml-auto flex items-center gap-2">
          {hasFilters && !adding && (
            <IconAction
              label="Reset filter"
              variant="ghost"
              onClick={() => reset()}
            >
              <RotateCcw />
            </IconAction>
          )}
          <IconAction
            label="Muat ulang"
            variant="outline"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw
              className={query.isFetching ? "motion-safe:animate-spin" : ""}
            />
          </IconAction>
          {!!editable.length && !adding && (
            <IconAction label="Usulan baru" onClick={() => setAdding(true)}>
              <Plus />
            </IconAction>
          )}
        </div>
      </div>
      {adding && (
        <NewUpdate
          projects={editable}
          initialProject={project}
          records={records}
          onCancel={() => setAdding(false)}
          onDone={(id) => {
            setAdding(false);
            reset(id);
          }}
        />
      )}
      {items.length === 0 ? (
        adding ? null : (
          <EmptyState
            title={
              hasFilters || offset
                ? "Tidak ada usulan untuk filter ini"
                : "Tidak ada usulan yang perlu ditinjau"
            }
            description={
              hasFilters || offset
                ? "Ubah filter atau kembali ke daftar sebelumnya."
                : "Pilih Semua status untuk melihat riwayat usulan."
            }
          />
        )
      ) : (
        <InboxPanel>
          <ul aria-label="Daftar usulan" className="min-w-0 divide-y">
            {items.map((item) => (
              <ProposalRow
                key={`${item.id}:${item.version}`}
                item={item}
                showPending={status !== "active"}
                project={byId.get(`${item.tenant_id}:${item.project_id}`)}
                records={records.filter(
                  (r) =>
                    r.project_id === item.project_id &&
                    r.tenant_id === item.tenant_id,
                )}
              />
            ))}
          </ul>
        </InboxPanel>
      )}
      {(offset > 0 || query.data.has_more) && (
        <div className="flex items-center justify-between gap-2">
          <IconAction
            label="Usulan sebelumnya"
            variant="outline"
            disabled={offset === 0}
            onClick={() =>
              change({ offset: offset > 50 ? offset - 50 : undefined })
            }
          >
            <ChevronLeft />
          </IconAction>
          <span className="text-muted-foreground text-sm">
            {items.length ? `${offset + 1}–${offset + items.length}` : null}
          </span>
          <IconAction
            label="Usulan berikutnya"
            variant="outline"
            disabled={!query.data.has_more}
            onClick={() => change({ offset: offset + 50 })}
          >
            <ChevronRight />
          </IconAction>
        </div>
      )}
    </div>
  );
}

function scopeKey(project: ProjectOption) {
  return `${project.tenant_id}:${project.id}`;
}

function NewUpdate({
  projects,
  initialProject,
  records,
  onCancel,
  onDone,
}: {
  projects: ProjectOption[];
  initialProject: string;
  records: ProjectRecord[];
  onCancel: () => void;
  onDone: (project: string) => void;
}) {
  const [id, setId] = useState(
    initialProject && projects.length === 1 && projects[0]
      ? scopeKey(projects[0])
      : "",
  );
  const project = projects.find((p) => scopeKey(p) === id);
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: ({
      fields,
      target,
    }: {
      fields: DraftFields;
      target: ProjectOption;
    }) =>
      unwrap(
        api.api.intelligence.manual({
          json: {
            ...fields,
            project_id: target.id,
            tenant_id: target.tenant_id,
          },
        }),
      ),
    onSuccess: async (_, input) => {
      await client.invalidateQueries({ queryKey: queryKeys.intelligence.all });
      toast.success("Usulan siap ditinjau.");
      onDone(input.target.id);
    },
    onError: toastApiError,
  });
  return (
    <section className="grid gap-3 rounded-2xl bg-card p-4">
      <h2 className="font-medium">Usulan baru</h2>
      <ProjectSelect
        value={id}
        label="Project usulan"
        onChange={setId}
        projects={projects.map((p) => ({ ...p, id: scopeKey(p) }))}
        disabled={mutation.isPending}
      />
      {project ? (
        <UpdateEditor
          key={id}
          pending={mutation.isPending}
          records={records.filter(
            (r) =>
              r.project_id === project.id && r.tenant_id === project.tenant_id,
          )}
          onSave={(fields) => mutation.mutate({ fields, target: project })}
          onCancel={onCancel}
        />
      ) : (
        <Button
          className="justify-self-start"
          variant="ghost"
          onClick={onCancel}
        >
          Batal
        </Button>
      )}
    </section>
  );
}

function snapshot(state: Proposal["current"]) {
  return `Customer ${state.customer_id ?? "—"} · Funnel ${displayValue("funnel_status", state.funnel_status)} · Stage ${displayValue("stage", state.current_stage)}`;
}

function ProposalRow({
  item,
  showPending,
  project,
  records,
}: {
  item: Proposal;
  showPending: boolean;
  project?: ProjectOption;
  records: ProjectRecord[];
}) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [type, setType] = useState("default");
  const editable =
    project?.can_edit &&
    (item.status === "pending" || item.status === "conflict");
  const critical = item.kind === "funnel_status" || item.kind === "stage";
  const isActivity = item.kind === "activity";
  const whatsappActivity = isActivity && item.source === "whatsapp";
  const [selectedPerson, setSelectedPerson] = useState<string>();
  const [remember, setRemember] = useState(false);
  const personKey = (u: NonNullable<Proposal["suggested"]>) =>
    JSON.stringify([u.tenant_id, u.personnel_id]);
  const selection =
    selectedPerson ?? (item.suggested ? personKey(item.suggested) : "none");
  const contributor = item.contributors?.find(
    (u) => personKey(u) === selection,
  );
  const types = useQuery({
    ...activityTypesQueryOptions,
    enabled: Boolean(editable && isActivity),
  });
  const review = useMutation({
    mutationFn: (input: Omit<ReviewUpdate, "version">) =>
      unwrap(
        api.api.intelligence.review({
          param: { id: item.id },
          json: {
            ...input,
            version: item.version,
            ...(whatsappActivity && input.action === "approve"
              ? {
                  personnel_id: contributor?.personnel_id,
                  contribution_team: contributor?.tenant_id,
                  remember_sender: remember && item.remember_allowed,
                }
              : {}),
          },
        }),
      ),
    onSuccess: ({ status }, input) => {
      setEditing(false);
      if (input.action === "reconcile") toast.success("Rekonsiliasi dicatat.");
      else if (input.action === "edit") toast.success("Usulan diperbarui.");
      else if (
        status === "conflict" &&
        (isActivity || item.kind === "action" || item.kind === "blocker")
      )
        toast.error("Periksa kemungkinan duplikat sebelum melanjutkan.");
      else if (status === "conflict")
        toast.error("Project berubah. Tinjau konflik sebelum melanjutkan.");
      else toast.success(updateStatuses[status] ?? "Usulan diperbarui.");
    },
    onError: toastApiError,
    onSettled: async () => {
      setConfirm(false);
      await refreshProjectData(client);
    },
  });
  const pending = review.isPending;
  const linked = records.find((r) => r.id === item.value);
  const activityDate =
    item.value ||
    toJakartaDate(item.evidence[0]?.occurred_at ?? item.created_at);
  return (
    <li className="min-w-0 px-4 py-3 sm:px-5 sm:py-4">
      <div className="grid min-w-0 items-center gap-x-5 gap-y-2 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="flex min-w-0 items-start gap-3">
          <div className="hidden sm:block">
            <InboxAvatar name={project?.label ?? "Project"} />
          </div>
          <div className="grid min-w-0 flex-1 gap-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  className="font-semibold text-base hover:underline"
                  to="/funnel"
                  search={{ project: item.project_id }}
                >
                  {project?.label ?? "Buka project"}
                </Link>
                {(showPending || item.status !== "pending") && (
                  <InboxStatus
                    tone={
                      item.status === "conflict"
                        ? "danger"
                        : item.status === "pending"
                          ? "warning"
                          : item.status === "applied"
                            ? "positive"
                            : "neutral"
                    }
                  >
                    {updateStatuses[item.status]}
                  </InboxStatus>
                )}
                {item.processing_mode && (
                  <Badge variant="outline">
                    {item.automatic
                      ? "Otomatis"
                      : item.processing_mode === "shadow"
                        ? "Draf"
                        : "Perlu tinjauan"}
                  </Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 text-muted-foreground text-xs max-sm:basis-full">
                <span>{updateSources[item.source]}</span>
                <time title={updateTime(item.created_at)}>
                  {compactTime(item.created_at)}
                </time>
                {item.approved_at && (
                  <span>Disetujui {compactTime(item.approved_at)}</span>
                )}
              </div>
            </div>
            {editing ? (
              <UpdateEditor
                initial={item}
                records={records}
                pending={pending}
                onCancel={() => setEditing(false)}
                onSave={(data) => review.mutate({ ...data, action: "edit" })}
              />
            ) : (
              <>
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="text-muted-foreground text-xs">
                    {updateKinds[item.kind]}
                  </span>
                  <p className="min-w-0 whitespace-pre-wrap">{item.summary}</p>
                </div>
                {(item.assignee || item.deadline) && (
                  <div className="flex flex-wrap gap-x-4 text-muted-foreground text-xs">
                    {item.assignee && <span>{item.assignee}</span>}
                    {item.deadline && (
                      <span>
                        Tenggat {formatTanggal(item.deadline)}{" "}
                        {item.deadline_time && `${item.deadline_time} WIB`}
                      </span>
                    )}
                  </div>
                )}
                {item.kind === "resolution" && (
                  <p>
                    Item terkait ·{" "}
                    {linked
                      ? `${linked.summary} · ${linked.assignee ?? "Belum ditugaskan"} · ${linked.deadline ?? "Tanpa tenggat"}${linked.deadline_time ? " " + linked.deadline_time + " WIB" : ""} · ${linked.status === "open" ? "Terbuka" : "Selesai"}`
                      : "Pilih item terbuka melalui Ubah"}
                  </p>
                )}
                {critical && (
                  <p className="font-medium">
                    {updateKinds[item.kind]} yang diusulkan ·{" "}
                    {displayValue(item.kind, item.value)}
                  </p>
                )}
                {critical && (
                  <div className="rounded-xl bg-raised p-3">
                    <p>Saat diusulkan · {snapshot(item.baseline)}</p>
                    <p>Sekarang · {snapshot(item.current)}</p>
                    {!!item.current.decision_at && (
                      <p>
                        Keputusan terakhir ·{" "}
                        {updateTime(item.current.decision_at)}
                      </p>
                    )}
                  </div>
                )}
                {item.processing_mode === "shadow" && editable && (
                  <p className="text-muted-foreground">Belum diterapkan</p>
                )}
                {editable &&
                  item.review_reason === "shadow" &&
                  item.classification &&
                  reasons[item.classification] && (
                    <p className="text-muted-foreground">
                      {reasons[item.classification]}
                    </p>
                  )}
                {editable &&
                  item.review_reason &&
                  reasons[item.review_reason] && (
                    <p className="text-muted-foreground">
                      {reasons[item.review_reason]}
                    </p>
                  )}
                {item.automatic && (
                  <div className="flex gap-2 text-xs">
                    <details className="min-w-0">
                      <summary className="cursor-pointer">
                        Rincian otomatis
                      </summary>
                      <span className="break-all">
                        Batch {item.batch_id ?? "—"}
                        <br />
                        Revisi aturan {item.policy_revision}
                      </span>
                    </details>
                    {isActivity ? (
                      <Link
                        className="text-primary"
                        to="/activities"
                        search={{ project_id: item.project_id }}
                      >
                        Periksa aktivitas
                      </Link>
                    ) : (
                      <Link
                        className="text-primary"
                        to="/funnel"
                        search={{ project: item.project_id }}
                      >
                        Periksa di Update project
                      </Link>
                    )}
                  </div>
                )}
                {item.automatic && item.reconciliation && project?.can_edit && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => setConfirm(true)}
                  >
                    Tandai sudah diperiksa
                  </Button>
                )}
                {item.reconciliation && (
                  <Badge variant="destructive">
                    Perlu rekonsiliasi · hasil sebelumnya tetap tersimpan
                  </Badge>
                )}
                {item.reason && (
                  <p className="text-muted-foreground">{item.reason}</p>
                )}
                {editable && item.sender_conflict && (
                  <p className="text-destructive">
                    Identitas pengirim berubah atau bertentangan dengan data
                    personnel. Periksa bukti sebelum memilih pelaksana.
                  </p>
                )}
                {editable && item.speaker && (
                  <p>Pengirim · {item.speaker.label}</p>
                )}
                {editable && !isActivity && item.suggested && (
                  <p>Personel terkait · {item.suggested.label}</p>
                )}
                {editable && whatsappActivity && (
                  <div className="grid gap-2">
                    <span>
                      Pelaksana aktivitas
                      {item.reported_contributor
                        ? " · " + item.reported_contributor
                        : ""}
                    </span>
                    <UpdateSelect
                      label="Pelaksana aktivitas"
                      options={{
                        none: "Pilih pelaksana",
                        ...Object.fromEntries(
                          (item.contributors ?? []).map((u) => [
                            personKey(u),
                            u.label,
                          ]),
                        ),
                      }}
                      value={selection}
                      onChange={(v) => {
                        setSelectedPerson(v);
                        setRemember(false);
                      }}
                    />
                    {item.remember_allowed && contributor && (
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={remember}
                          onChange={(e) => setRemember(e.target.checked)}
                        />
                        Ingat pengirim sebagai {contributor.label}
                      </label>
                    )}
                    {!contributor && (
                      <p>
                        Pilih pelaksana yang terverifikasi. Untuk tim lain,
                        minta peninjau yang memiliki akses ke kedua tim.
                      </p>
                    )}
                  </div>
                )}
                {isActivity && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span>
                      Aktivitas · {activityDate}
                      {editable && !whatsappActivity
                        ? " · Dicatat atas nama Anda"
                        : ""}
                    </span>
                    {editable && (
                      <div className="w-56">
                        <UpdateSelect
                          label="Tipe aktivitas"
                          options={{
                            default: "Tipe bawaan",
                            ...Object.fromEntries(
                              (types.data ?? []).map((t) => [
                                t.id,
                                activityLabel(t.name),
                              ]),
                            ),
                          }}
                          value={type}
                          onChange={setType}
                        />
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
        <div
          className={
            item.status === "conflict"
              ? "col-span-full flex flex-wrap gap-2"
              : "flex flex-wrap items-center justify-end gap-2 empty:hidden"
          }
        >
          {!!item.evidence?.length && (
            <IconAction
              label={`${evidenceOpen ? "Sembunyikan" : "Lihat"} bukti (${item.evidence.length})`}
              variant={evidenceOpen ? "secondary" : "ghost"}
              aria-expanded={evidenceOpen}
              aria-controls={`evidence-${item.id}`}
              className="mr-auto size-9 text-muted-foreground aria-expanded:text-primary sm:mr-1"
              onClick={() => setEvidenceOpen(!evidenceOpen)}
            >
              <Paperclip />
            </IconAction>
          )}
          {!editing && editable && (
            <div className="flex flex-wrap items-center justify-end gap-1">
              {item.status === "conflict" && item.related?.length ? (
                <div className="grid w-full gap-2">
                  {item.related.map((target) => (
                    <div
                      key={target.id}
                      className="flex flex-wrap items-center gap-2 rounded-lg bg-raised p-2 text-sm"
                    >
                      <span>
                        {[
                          target.summary,
                          target.date,
                          target.assignee,
                          target.deadline,
                          target.deadline_time && target.deadline_time + " WIB",
                          target.status === "resolved" ? "Selesai" : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() =>
                          review.mutate({
                            action: "approve",
                            decision: "attach",
                            related_id: target.id,
                            related_version: target.version,
                          })
                        }
                      >
                        {target.unlinked
                          ? "Tautkan project dan bukti"
                          : "Tautkan bukti"}
                      </Button>
                      {target.status === "resolved" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={pending}
                          onClick={() =>
                            review.mutate({
                              action: "approve",
                              decision: "reopen",
                              related_id: target.id,
                              related_version: target.version,
                            })
                          }
                        >
                          Buka kembali
                        </Button>
                      )}
                    </div>
                  ))}
                  <Button
                    size="sm"
                    disabled={pending}
                    onClick={() =>
                      review.mutate({
                        action: "approve",
                        decision: "new",
                        type_id:
                          isActivity && type !== "default" ? type : undefined,
                      })
                    }
                  >
                    Konfirmasi sebagai item berbeda
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() =>
                      review.mutate({
                        action: "rebase",
                        funnel_revision: item.current.funnel_revision,
                      })
                    }
                  >
                    Periksa ulang kecocokan
                  </Button>
                </div>
              ) : item.status === "conflict" ? (
                <Button
                  size="sm"
                  disabled={pending}
                  onClick={() =>
                    review.mutate({
                      action: "rebase",
                      change_closed:
                        critical &&
                        ["won", "lost", "dropped"].includes(
                          item.current.funnel_status,
                        ),
                      funnel_revision: item.current.funnel_revision,
                    })
                  }
                >
                  {critical &&
                  ["won", "lost", "dropped"].includes(
                    item.current.funnel_status,
                  )
                    ? "Izinkan perubahan deal tertutup"
                    : "Gunakan keputusan terbaru sebagai acuan"}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={
                    pending ||
                    (whatsappActivity && !contributor) ||
                    (item.kind === "resolution" && linked?.status !== "open")
                  }
                  onClick={() =>
                    critical
                      ? setConfirm(true)
                      : review.mutate({
                          action: "approve",
                          type_id:
                            isActivity && type !== "default" ? type : undefined,
                        })
                  }
                >
                  <Check /> Setujui
                </Button>
              )}
              <IconAction
                label="Ubah"
                className="size-9"
                variant="ghost"
                disabled={pending}
                onClick={() => setEditing(true)}
              >
                <Pencil />
              </IconAction>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    disabled={pending}
                    variant="ghost"
                    size="icon"
                    aria-label="Keputusan lain"
                  >
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    disabled={pending}
                    onSelect={() => review.mutate({ action: "reject" })}
                  >
                    <X />
                    Tolak usulan
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={pending}
                    onSelect={() => review.mutate({ action: "dismiss" })}
                  >
                    <CircleOff />
                    Tidak relevan
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </div>
        {!!item.evidence?.length && (
          <div
            id={`evidence-${item.id}`}
            hidden={!evidenceOpen}
            className="col-span-full divide-y rounded-lg bg-raised px-3 sm:ml-[3.25rem]"
          >
            {evidenceOpen &&
              item.evidence.map((e) => (
                <blockquote key={e.event_id} className="grid gap-1 py-2.5">
                  <div className="flex flex-wrap gap-x-3 text-muted-foreground text-xs">
                    <span className="font-semibold">
                      {e.sender ?? updateSources[item.source]}
                    </span>
                    <time
                      title={`${updateTime(e.occurred_at)}. Diterima ${updateTime(e.ingested_at)}`}
                    >
                      {compactTime(e.occurred_at)}
                    </time>
                    {e.body === item.summary && !editing && (
                      <span className="ml-auto">Sesuai usulan</span>
                    )}
                  </div>
                  {(editing || e.body !== item.summary) && (
                    <p className="whitespace-pre-wrap">
                      {e.body ?? "Isi bukti tidak tersedia."}
                    </p>
                  )}
                </blockquote>
              ))}
          </div>
        )}
      </div>
      {confirm && item.automatic && (
        <ConfirmDialog
          open
          onOpenChange={setConfirm}
          pending={pending}
          title="Selesaikan rekonsiliasi?"
          description="Pastikan catatan sudah diperiksa dan dikoreksi bila perlu. Tindakan ini hanya menutup tanda rekonsiliasi."
          confirmLabel="Sudah diperiksa"
          onConfirm={() =>
            review.mutate({ action: "reconcile", confirmed: true })
          }
        />
      )}
      {confirm && !item.automatic && (
        <ConfirmDialog
          open
          onOpenChange={setConfirm}
          title={`Ubah ${updateKinds[item.kind]}?`}
          description={`${project?.label} · ${snapshot(item.current)}. Terapkan ${displayValue(item.kind, item.value)}? Aturan project dapat mengubah status dan stage terkait.`}
          confirmLabel="Setujui perubahan"
          pending={pending}
          onConfirm={() =>
            review.mutate({ action: "approve", confirmed: true })
          }
        />
      )}
    </li>
  );
}
