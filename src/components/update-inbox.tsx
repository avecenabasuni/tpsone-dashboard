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
import { Link } from "@tanstack/react-router";
import { ChevronRight, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { activityTypesQueryOptions } from "@/lib/activities";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import {
  intelligenceOptions,
  refreshProjectData,
  updateTime,
} from "@/lib/intelligence";
import { queryKeys } from "@/lib/query-keys";
import { ConfirmDialog } from "./confirm-dialog";
import { EmptyState } from "./empty-state";
import { FilterField } from "./filter-field";
import { InboxAvatar, InboxPanel, InboxStatus, InboxToolbar } from "./inbox-ui";
import { ProjectSelect } from "./project-select";
import { QueryError } from "./query-error";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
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

export function UpdateInbox({ initialProject }: { initialProject?: string }) {
  const [project, setProject] = useState(initialProject ?? "");
  const [status, setStatus] = useState("active");
  const [source, setSource] = useState("all");
  const [kind, setKind] = useState("all");
  const [offset, setOffset] = useState(0);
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
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <FilterField label="Project">
          <ProjectSelect
            projects={[...unique.values()]}
            label="Filter project"
            empty="Semua project"
            value={project}
            onChange={(id) => {
              setAdding(false);
              setProject(id);
              setOffset(0);
            }}
          />
        </FilterField>
        <FilterField label="Sumber">
          <UpdateSelect
            label="Filter sumber"
            options={{ all: "Semua sumber", ...updateSources }}
            value={source}
            onChange={(value) => {
              setSource(value);
              setOffset(0);
            }}
          />
        </FilterField>
        <FilterField label="Status">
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
              setStatus(value);
              setOffset(0);
            }}
          />
        </FilterField>
        <FilterField label="Jenis">
          <UpdateSelect
            label="Filter jenis"
            options={{ all: "Semua jenis", ...updateKinds }}
            value={kind}
            onChange={(value) => {
              setKind(value);
              setOffset(0);
            }}
          />
        </FilterField>
      </div>
      <InboxToolbar
        title="Daftar usulan"
        count={
          items.length && (offset || query.data.has_more)
            ? `${offset + 1}–${offset + items.length}`
            : items.length
        }
        busy={query.isFetching}
        onRefresh={() => void query.refetch()}
      >
        {hasFilters && !adding && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setProject("");
              setSource("all");
              setStatus("active");
              setKind("all");
              setOffset(0);
            }}
          >
            Reset filter
          </Button>
        )}
        {!!editable.length && !adding && (
          <Button onClick={() => setAdding(true)}>
            <Plus />
            Usulan baru
          </Button>
        )}
      </InboxToolbar>
      {adding && (
        <NewUpdate
          projects={editable}
          initialProject={project}
          records={records}
          onCancel={() => setAdding(false)}
          onDone={(id) => {
            setAdding(false);
            setStatus("active");
            setSource("all");
            setKind("all");
            setOffset(0);
            setProject(id);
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
        <ul className="grid min-w-0 gap-3">
          {items.map((item) => (
            <ProposalRow
              key={`${item.id}:${item.version}`}
              item={item}
              project={byId.get(`${item.tenant_id}:${item.project_id}`)}
              records={records.filter(
                (r) =>
                  r.project_id === item.project_id &&
                  r.tenant_id === item.tenant_id,
              )}
            />
          ))}
        </ul>
      )}
      {(offset > 0 || query.data.has_more) && (
        <div className="flex justify-between gap-2">
          <Button
            variant="outline"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - 50))}
          >
            Sebelumnya
          </Button>
          <Button
            variant="outline"
            disabled={!query.data.has_more}
            onClick={() => setOffset(offset + 50)}
          >
            Berikutnya
          </Button>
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
  project,
  records,
}: {
  item: Proposal;
  project?: ProjectOption;
  records: ProjectRecord[];
}) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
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
    <li className="min-w-0">
      <InboxPanel>
        <div className="grid min-w-0 gap-3 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <InboxAvatar name={project?.label ?? "Project"} />
            <div className="grid min-w-0 gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  className="font-semibold text-base hover:underline"
                  to="/funnel"
                  search={{ project: item.project_id }}
                >
                  {project?.label ?? "Buka project"}
                </Link>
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
              <span className="text-muted-foreground text-xs">
                {updateSources[item.source]} · Diusulkan{" "}
                {updateTime(item.created_at)}
                {item.approved_at &&
                  " · Disetujui " + updateTime(item.approved_at)}
              </span>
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
              <p className="whitespace-pre-wrap">
                <strong className="font-medium">
                  {updateKinds[item.kind]}
                </strong>{" "}
                · {item.summary}
              </p>
              {(item.assignee || item.deadline) && (
                <p>
                  Penanggung jawab {item.assignee ?? "belum ditentukan"} ·
                  Tenggat{" "}
                  {item.deadline
                    ? formatTanggal(item.deadline) +
                      (item.deadline_time
                        ? " " + item.deadline_time + " WIB"
                        : "")
                    : "belum ditentukan"}
                </p>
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
                  <span>
                    Batch {item.batch_id?.slice(0, 8)} · Aturan{" "}
                    {item.policy_revision}
                  </span>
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
                      Pilih pelaksana yang terverifikasi. Untuk tim lain, minta
                      peninjau yang memiliki akses ke kedua tim.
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
                            (types.data ?? []).map((t) => [t.id, t.name]),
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
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 empty:hidden">
            {!!item.evidence?.length && (
              <details className="group min-w-0 open:w-full">
                <summary className="flex min-h-8 w-fit cursor-pointer list-none items-center gap-1 font-medium text-primary dark:text-blue-200 [&::-webkit-details-marker]:hidden">
                  <ChevronRight className="size-4 group-open:rotate-90" />
                  Lihat bukti ({item.evidence.length})
                </summary>
                {item.evidence.map((e) => (
                  <blockquote
                    key={e.event_id}
                    className="mt-2 rounded-xl bg-raised p-3"
                  >
                    <p className="text-muted-foreground text-xs">
                      {e.sender ?? updateSources[item.source]} ·{" "}
                      {updateTime(e.occurred_at)} · Diterima{" "}
                      {updateTime(e.ingested_at)}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap">
                      {e.body ?? "Isi bukti tidak tersedia."}
                    </p>
                  </blockquote>
                ))}
              </details>
            )}
            {!editing && editable && (
              <div className="flex flex-wrap gap-1 sm:ml-auto sm:gap-2">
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
                            target.deadline_time &&
                              target.deadline_time + " WIB",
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
                              isActivity && type !== "default"
                                ? type
                                : undefined,
                          })
                    }
                  >
                    Setujui
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => setEditing(true)}
                >
                  Ubah
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => review.mutate({ action: "reject" })}
                >
                  Tolak
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => review.mutate({ action: "dismiss" })}
                >
                  Abaikan
                </Button>
              </div>
            )}
          </div>
        </div>
      </InboxPanel>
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
