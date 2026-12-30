import { isIsoDate, toJakartaDate } from "@shared/dates";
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
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleOff,
  Keyboard,
  ListEnd,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  SquarePen,
  X,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useIsMobile } from "@/hooks/use-mobile";
import { activityTypesQueryOptions } from "@/lib/activities";
import { activityLabel } from "@/lib/activity-label";
import { api } from "@/lib/api";
import { apiErrorToastMessage, unwrap } from "@/lib/api-error";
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
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { ListSkeleton } from "./ui/skeleton";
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

function reviewKey(item: Proposal) {
  return JSON.stringify([item.tenant_id, item.id, item.version]);
}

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
  // Keep the filter triggers mounted while replacing the results. Never
  // carry evidence or actions from the previous query into the new list.
  const { items = [], projects = [] } = query.data ?? {};
  const records = query.data?.records;
  const recordsByProject = useMemo(() => {
    const grouped = new Map<string, ProjectRecord[]>();
    for (const record of records ?? []) {
      const key = JSON.stringify([record.tenant_id, record.project_id]);
      const group = grouped.get(key);
      if (group) group.push(record);
      else grouped.set(key, [record]);
    }
    return grouped;
  }, [records]);
  const [later, setLater] = useState<Set<string>>(() => new Set());
  const deferred = (item: Proposal) => later.has(reviewKey(item));
  const ordered = [
    ...items.filter((item) => !deferred(item)),
    ...items.filter(deferred),
  ];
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
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="grid min-w-0 basis-full grid-cols-2 gap-2 lg:flex-1 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <ProjectSelect
            projects={[...unique.values()]}
            label="Filter Project"
            fallback={query.isPending ? "Memuat project…" : undefined}
            empty="Semua project"
            value={project}
            onChange={(id) => {
              setAdding(false);
              change({ project: id || undefined });
            }}
          />

          <UpdateSelect
            label="Filter Sumber"
            options={{ all: "Semua sumber", ...updateSources }}
            value={source}
            onChange={(value) => {
              change({ source: value === "all" ? undefined : value });
            }}
          />

          <UpdateSelect
            label="Filter Status"
            options={{
              active: "Perlu Ditinjau",
              all: "Semua status",
              reconcile: "Perlu Rekonsiliasi",
              automatic: "Riwayat Otomatis",
              ...updateStatuses,
            }}
            value={status}
            onChange={(value) => {
              change({ status: value === "active" ? undefined : value });
            }}
          />

          <UpdateSelect
            label="Filter Jenis"
            options={{ all: "Semua jenis", ...updateKinds }}
            value={kind}
            onChange={(value) => {
              change({ kind: value === "all" ? undefined : value });
            }}
          />
        </div>
        <span className="sr-only" aria-live="polite">
          {query.isRefetching
            ? "Memperbarui usulan…"
            : query.isSuccess && items.length > 0
              ? `Menampilkan usulan ${offset + 1} sampai ${offset + items.length}.`
              : null}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {items.length > 1 && <QueueShortcuts />}
          {hasFilters && !adding && items.length > 0 && (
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
            aria-busy={query.isFetching}
            variant="outline"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw
              className={query.isFetching ? "motion-safe:animate-spin" : ""}
            />
          </IconAction>
          {!!editable.length && !adding && (
            <IconAction label="Tambah usulan" onClick={() => setAdding(true)}>
              <Plus />
            </IconAction>
          )}
        </div>
      </div>
      {adding && (
        <NewUpdate
          projects={editable}
          initialProject={project}
          records={records ?? []}
          onCancel={() => setAdding(false)}
          onDone={(id) => {
            setAdding(false);
            reset(id);
          }}
        />
      )}
      {query.isError ? (
        <QueryError error={query.error} onRetry={() => void query.refetch()} />
      ) : query.isPending ? (
        <InboxPanel>
          <ListSkeleton kind="usulan" />
        </InboxPanel>
      ) : items.length === 0 ? (
        adding ? null : (
          <EmptyState
            action={
              offset > 0 ? (
                <Button
                  variant="outline"
                  onClick={() => change({ offset: undefined })}
                >
                  Kembali ke halaman pertama
                </Button>
              ) : hasFilters ? (
                <Button variant="outline" onClick={() => reset()}>
                  Reset filter
                </Button>
              ) : undefined
            }
            title={
              offset > 0
                ? "Tidak ada usulan di halaman ini"
                : hasFilters
                  ? "Tidak ada usulan untuk filter ini"
                  : "Tidak ada usulan yang perlu ditinjau"
            }
            description={
              offset > 0
                ? "Kembali ke halaman pertama untuk melihat usulan dengan filter yang sama."
                : hasFilters
                  ? "Coba filter lain atau reset filter."
                  : "Pilih Semua status untuk melihat riwayat usulan."
            }
          />
        )
      ) : (
        <InboxPanel>
          <ul aria-label="Daftar Usulan" className="min-w-0 divide-y">
            {ordered.map((item) => (
              <ProposalRow
                key={reviewKey(item)}
                deferred={deferred(item)}
                toggleDeferred={() =>
                  setLater((previous) => {
                    const next = new Set(previous);
                    const key = reviewKey(item);
                    if (!next.delete(key)) next.add(key);
                    return next;
                  })
                }
                item={item}
                showPending={status !== "active"}
                project={byId.get(`${item.tenant_id}:${item.project_id}`)}
                records={
                  recordsByProject.get(
                    JSON.stringify([item.tenant_id, item.project_id]),
                  ) ?? []
                }
              />
            ))}
          </ul>
        </InboxPanel>
      )}
      {query.data && (offset > 0 || query.data.has_more) && (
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
  });
  return (
    <section className="grid gap-3 record-card">
      <h2 className="font-medium">Usulan Baru</h2>
      {mutation.isError && (
        <p role="alert" className="text-sm text-destructive">
          {apiErrorToastMessage(mutation.error)}
        </p>
      )}
      <ProjectSelect
        value={id}
        label="Project Usulan"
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

function ReviewField({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 [overflow-wrap:anywhere]">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium">{value}</span>
    </span>
  );
}

function ProjectSnapshot({
  state,
  title,
}: {
  state: Proposal["current"];
  title: string;
}) {
  return (
    <span className="grid min-w-0 gap-1">
      <span className="font-semibold">{title}</span>
      <ReviewField
        label="ID Customer"
        value={state.customer_id ?? "Belum diisi"}
      />
      <ReviewField
        label={updateKinds.funnel_status}
        value={displayValue("funnel_status", state.funnel_status)}
      />
      <ReviewField
        label={updateKinds.stage}
        value={displayValue("stage", state.current_stage)}
      />
    </span>
  );
}

function ProposalRow({
  deferred,
  toggleDeferred,
  item,
  showPending,
  project,
  records,
}: {
  deferred: boolean;
  toggleDeferred: () => void;
  item: Proposal;
  showPending: boolean;
  project?: ProjectOption;
  records: ProjectRecord[];
}) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const mobile = useIsMobile();
  const [decisions, setDecisions] = useState(false);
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
  const row = useRef<HTMLLIElement>(null);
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
    onSettled: async (_, error) => {
      setConfirm(false);
      if (error) return;
      const current = row.current;
      const neighbor =
        current?.nextElementSibling ?? current?.previousElementSibling;
      const restore =
        current?.contains(document.activeElement) ||
        document.activeElement === document.body;
      await refreshProjectData(client);
      requestAnimationFrame(() => {
        if (!restore || document.activeElement !== document.body) return;
        const target = current?.isConnected ? current : neighbor;
        const action =
          target?.querySelector<HTMLElement>("button:enabled, a[href]") ??
          document.querySelector<HTMLElement>('main [aria-label="Muat ulang"]');
        action?.focus({ preventScroll: true });
        action?.scrollIntoView({ block: "nearest" });
      });
    },
  });
  const SourceIcon = {
    manual: SquarePen,
    whatsapp: MessageCircle,
    gmail: Mail,
    calendar: CalendarDays,
  }[item.source];
  const pending = review.isPending;
  function changeQueue() {
    const current = row.current;
    const next = !deferred && current?.nextElementSibling;
    toggleDeferred();
    requestAnimationFrame(() => {
      const target = next || current;
      target?.querySelector<HTMLElement>("[data-review-link]")?.focus();
    });
  }
  function navigateReview(event: React.KeyboardEvent<HTMLElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    if (event.key !== "j" && event.key !== "k") return;
    const target = event.target as HTMLElement;
    if (!target.hasAttribute("data-review-link")) return;
    const sibling =
      event.key === "j"
        ? row.current?.nextElementSibling
        : row.current?.previousElementSibling;
    const next = sibling?.querySelector<HTMLElement>("[data-review-link]");
    if (next) {
      event.preventDefault();
      next.focus();
      next.scrollIntoView({ block: "nearest" });
    }
  }
  if (deferred && editable)
    return (
      <li
        ref={row}
        onKeyDown={navigateReview}
        className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5"
      >
        <div className="grid min-w-0 flex-1 basis-40 gap-1">
          <span className="font-semibold">{project?.label}</span>
          <span className="line-clamp-2 text-muted-foreground">
            {item.summary}
          </span>
          <span className="text-muted-foreground text-xs">
            Ditunda sampai Anda meninggalkan Update Inbox atau memuat ulang
            halaman.
          </span>
        </div>
        <Button
          data-review-link=""
          aria-keyshortcuts="j k"
          variant="outline"
          size="sm"
          onClick={changeQueue}
        >
          Tinjau sekarang
        </Button>
      </li>
    );
  const linked = records.find((r) => r.id === item.value);
  const activityDate =
    item.value ||
    toJakartaDate(item.evidence[0]?.occurred_at ?? item.created_at);
  return (
    <li
      ref={row}
      onKeyDown={navigateReview}
      aria-busy={pending}
      className="min-w-0 px-4 py-3 sm:px-5 sm:py-4 aria-busy:bg-raised"
    >
      {review.isError && (
        <p role="alert" className="mb-2 text-sm text-destructive">
          {apiErrorToastMessage(review.error)}
        </p>
      )}
      <div className="grid min-w-0 items-center gap-x-5 gap-y-2 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="flex min-w-0 items-start gap-3 lg:items-center">
          <div className="hidden sm:block">
            <InboxAvatar name={project?.label ?? "Project"} />
          </div>
          <div className="grid min-w-0 flex-1 gap-1 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-x-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 lg:contents">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  data-review-link=""
                  aria-keyshortcuts="j k"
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
                {critical && editable && item.status !== "conflict" && (
                  <InboxStatus tone="warning">Perubahan Penting</InboxStatus>
                )}
                {item.processing_mode && (
                  <Badge variant="outline">
                    {item.automatic
                      ? "Otomatis"
                      : item.processing_mode === "shadow"
                        ? "Draf"
                        : "Perlu Tinjauan"}
                  </Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 text-muted-foreground text-xs max-sm:basis-full sm:ml-auto lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:w-[12.75rem] lg:self-center">
                <span className="inline-flex items-center gap-1.5 sm:w-24">
                  <SourceIcon aria-hidden className="size-3.5" />
                  {updateSources[item.source]}
                </span>
                <time
                  className="tabular-nums sm:w-24 sm:text-right"
                  title={updateTime(item.created_at)}
                >
                  {compactTime(item.created_at)}
                </time>
                {item.approved_at && (
                  <span>Disetujui {compactTime(item.approved_at)}</span>
                )}
              </div>
            </div>
            <div className="contents lg:col-start-1 lg:row-start-2 lg:grid lg:min-w-0 lg:gap-1">
              {editing ? (
                <UpdateEditor
                  initial={item}
                  records={records}
                  pending={pending}
                  onCancel={() => {
                    review.reset();
                    setEditing(false);
                  }}
                  onSave={(data) => review.mutate({ ...data, action: "edit" })}
                />
              ) : (
                <>
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-muted-foreground text-xs">
                      {updateKinds[item.kind]}
                    </span>
                    <p className="min-w-0 whitespace-pre-wrap">
                      {item.summary}
                    </p>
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
                  {item.kind === "resolution" &&
                    (linked ? (
                      <div className="grid gap-1">
                        <ReviewField
                          label="Item Terkait"
                          value={linked.summary}
                        />
                        <div className="flex flex-wrap gap-x-4 text-muted-foreground text-xs">
                          <span>{linked.assignee ?? "Belum ditugaskan"}</span>
                          <span>
                            {linked.deadline
                              ? `Tenggat ${formatTanggal(linked.deadline)}${linked.deadline_time ? ` pukul ${linked.deadline_time} WIB` : ""}`
                              : "Tanpa tenggat"}
                          </span>
                          <span>
                            {linked.status === "open" ? "Terbuka" : "Selesai"}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <p>
                        Pilih Ubah untuk menentukan item yang akan diselesaikan.
                      </p>
                    ))}
                  {critical && (
                    <div className="grid gap-3 rounded-xl bg-raised p-3 text-sm">
                      <ReviewField
                        label={
                          item.kind === "stage"
                            ? "Usulan Stage Teknis"
                            : "Usulan Status Funnel"
                        }
                        value={displayValue(item.kind, item.value)}
                      />
                      <div className="grid gap-3 sm:grid-cols-2">
                        <ProjectSnapshot
                          title="Saat Diusulkan"
                          state={item.baseline}
                        />
                        <ProjectSnapshot
                          title="Sekarang"
                          state={item.current}
                        />
                      </div>
                      {!!item.current.decision_at && (
                        <ReviewField
                          label="Keputusan Terakhir"
                          value={updateTime(item.current.decision_at)}
                        />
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
                          Rincian Otomatis
                        </summary>
                        <span className="break-all">
                          Batch {item.batch_id ?? "—"}
                          <br />
                          Revisi aturan {item.policy_revision}
                        </span>
                      </details>
                      {isActivity ? (
                        <Link
                          className="text-activity"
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
                  {item.automatic &&
                    item.reconciliation &&
                    project?.can_edit && (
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
                    <div>
                      <Badge variant="destructive">Perlu Rekonsiliasi</Badge>
                      <p>
                        Periksa kembali catatan ini. Hasil sebelumnya tetap
                        tersimpan.
                      </p>
                    </div>
                  )}
                  {item.reason && (
                    <p className="text-muted-foreground">{item.reason}</p>
                  )}
                  {editable && item.sender_conflict && (
                    <p className="text-destructive">
                      Identitas pengirim berubah atau bertentangan dengan data
                      personel. Periksa bukti sebelum memilih pelaksana.
                    </p>
                  )}
                  {editable && item.speaker && (
                    <ReviewField label="Pengirim" value={item.speaker.label} />
                  )}
                  {editable && !isActivity && item.suggested && (
                    <ReviewField
                      label="Personel Terkait"
                      value={item.suggested.label}
                    />
                  )}
                  {editable && whatsappActivity && (
                    <div className="grid gap-2">
                      <span>Pelaksana Aktivitas</span>
                      {item.reported_contributor && (
                        <span className="text-muted-foreground text-sm">
                          Nama dalam pesan WhatsApp: {item.reported_contributor}
                        </span>
                      )}
                      <UpdateSelect
                        label="Pelaksana Aktivitas"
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
                        {isIsoDate(activityDate)
                          ? formatTanggal(activityDate)
                          : activityDate}
                      </span>
                      {editable && !whatsappActivity && (
                        <span>Aktivitas akan dicatat atas nama Anda.</span>
                      )}
                      {editable && (
                        <div className="w-56">
                          <UpdateSelect
                            label="Tipe Aktivitas"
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
        </div>
        <div
          className={
            item.status === "conflict"
              ? "col-span-full flex flex-wrap gap-2"
              : !editing && editable
                ? "flex flex-wrap items-center justify-end gap-2 lg:min-w-[20rem]"
                : "flex flex-wrap items-center justify-end gap-2 empty:hidden"
          }
        >
          {!!item.evidence?.length && (
            <Button
              size="sm"
              aria-label={`${evidenceOpen ? "Sembunyikan" : "Lihat"} bukti (${item.evidence.length})`}
              variant={evidenceOpen ? "secondary" : "ghost"}
              aria-expanded={evidenceOpen}
              aria-controls={`evidence-${item.id}`}
              className="mr-auto min-h-11 text-muted-foreground aria-expanded:text-intelligence sm:mr-1 sm:min-h-9"
              onClick={() => setEvidenceOpen((open) => !open)}
            >
              <Paperclip /> Bukti ({item.evidence.length})
            </Button>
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
                      <span className="grid gap-1 [overflow-wrap:anywhere]">
                        <span>{target.summary}</span>
                        <span className="flex flex-wrap gap-x-3 text-muted-foreground">
                          {target.date && (
                            <span>{formatTanggal(target.date)}</span>
                          )}
                          {target.assignee && <span>{target.assignee}</span>}
                          {target.deadline && (
                            <span>
                              Tenggat {formatTanggal(target.deadline)}
                              {target.deadline_time &&
                                ` pukul ${target.deadline_time} WIB`}
                            </span>
                          )}
                          {target.status === "resolved" && <span>Selesai</span>}
                        </span>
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
                  className="min-h-11 shadow-none"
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
                className="size-11"
                variant="ghost"
                disabled={pending}
                onClick={() => {
                  review.reset();
                  setEditing(true);
                }}
              >
                <Pencil />
              </IconAction>
              {mobile ? (
                <Button
                  aria-label={`Keputusan lain untuk ${item.summary}`}
                  variant="ghost"
                  size="icon"
                  className="size-11"
                  disabled={pending}
                  aria-expanded={decisions}
                  onClick={() => setDecisions(!decisions)}
                >
                  <MoreHorizontal />
                </Button>
              ) : (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      disabled={pending}
                      variant="ghost"
                      size="icon"
                      className="size-11"
                      aria-label={`Keputusan lain untuk ${item.summary}`}
                    >
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem disabled={pending} onSelect={changeQueue}>
                      <ListEnd />
                      Pindahkan ke akhir antrean
                    </DropdownMenuItem>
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
              )}
            </div>
          )}
        </div>
        {mobile && decisions && !editing && editable && (
          <fieldset
            aria-label={`Keputusan lain untuk ${item.summary}`}
            className="col-span-full grid gap-1 pt-2"
          >
            <Button
              className="min-h-11 justify-start whitespace-normal text-left"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                setDecisions(false);
                changeQueue();
              }}
            >
              <ListEnd />
              Pindahkan ke akhir antrean
            </Button>
            <Button
              className="min-h-11 justify-start"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                setDecisions(false);
                review.mutate({ action: "reject" });
              }}
            >
              <X />
              Tolak usulan
            </Button>
            <Button
              className="min-h-11 justify-start"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                setDecisions(false);
                review.mutate({ action: "dismiss" });
              }}
            >
              <CircleOff />
              Tidak relevan
            </Button>
          </fieldset>
        )}
        {!!item.evidence?.length && (
          <div
            id={`evidence-${item.id}`}
            hidden={!evidenceOpen}
            className="motion-fade col-span-full divide-y rounded-lg bg-raised px-3 sm:ml-[3.25rem]"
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
                  <p className="whitespace-pre-wrap">
                    {e.body ?? "Isi bukti tidak tersedia."}
                  </p>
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
          title={
            item.kind === "stage" ? "Ubah stage teknis?" : "Ubah status funnel?"
          }
          description={
            <span className="grid min-w-0 gap-3 [overflow-wrap:anywhere]">
              <span className="font-medium">
                {project?.label ?? item.project_id}
              </span>
              <ProjectSnapshot title="Sekarang" state={item.current} />
              <span>
                Terapkan <strong>{displayValue(item.kind, item.value)}</strong>?
                Aturan project dapat mengubah status dan stage terkait.
              </span>
            </span>
          }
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

function QueueShortcuts() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Pintasan Keyboard"
          title="Pintasan Keyboard"
        >
          <Keyboard />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Pintasan Keyboard"
        className="space-y-3 text-sm"
      >
        <h2 className="font-semibold">Pintasan Keyboard</h2>
        <p className="text-muted-foreground">
          Fokuskan nama project atau tombol Tinjau sekarang.
        </p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2">
          <dt>
            <kbd>J</kbd>
          </dt>
          <dd>Usulan berikutnya</dd>
          <dt>
            <kbd>K</kbd>
          </dt>
          <dd>Usulan sebelumnya</dd>
        </dl>
      </PopoverContent>
    </Popover>
  );
}
