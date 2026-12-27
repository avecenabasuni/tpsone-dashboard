import { DEAL_TYPE_LABELS, formatTargetClose } from "@shared/deal-fields";
import { formatDealValue, formatTanggal } from "@shared/format";
import { FUNNEL_STATUS_LABELS } from "@shared/funnel-status";
import type {
  MeResponse,
  ProjectDetailView,
  ProjectStageView,
  RenewalDraft,
} from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouteContext, useRouter } from "@tanstack/react-router";
import { LockKeyhole, Pencil } from "lucide-react";
import type { ReactNode } from "react";
import { AgingCell } from "@/components/aging-cell";
import { DealSuggestions } from "@/components/deal-suggestions";
import { SharedDealBadge } from "@/components/funnel-status-badge";
import { NextStepsSection } from "@/components/next-steps";
import { PocResultBadge } from "@/components/poc-result-badge";
import { ProjectAttachments } from "@/components/project-attachments";
import { ProjectComments } from "@/components/project-comments";
import { ProjectDivisions } from "@/components/project-divisions";
import { ProjectHistory } from "@/components/project-history";
import { ProjectUpdates } from "@/components/project-updates";
import { QueryError } from "@/components/query-error";
import { StageChip } from "@/components/stage-chip";
import { Button } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useWideScreen } from "@/hooks/use-wide-screen";
import { ApiError, toastApiError } from "@/lib/api-error";
import { saveTenantSelection } from "@/lib/me";
import { type ProjectTab, projectDetailQueryOptions } from "@/lib/projects";
import { getSelected } from "@/lib/tenant-selection";

type DrawerTabs = {
  onEdit: (project: ProjectDetailView) => void;
  tab: ProjectTab;
  onTabChange: (tab: ProjectTab) => void;
};

/**
 * Detail project dalam panel samping. Dibuka lewat `?project=<id>`. Stage
 * diubah lewat form project, sehingga timeline di sini hanya untuk dibaca.
 * Tab Update juga menampilkan aktivitas yang ditautkan dari halaman Aktivitas.
 */
export function ProjectDrawer({
  tab,
  onTabChange,
  projectId,
  onClose,
  onOpen,
  onEditRenewal,
  onEdit,
}: DrawerTabs & {
  projectId: string | null;
  onClose: () => void;
  /** Buka form project dengan isian awal renewal. */
  onEditRenewal: (draft: RenewalDraft) => void;
  /** Buka project lain di panel ini (mis. salinan setelah melepas deal). */
  onOpen?: (id: string) => void;
}) {
  return (
    <Sheet
      open={projectId !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-xl">
        {projectId ? (
          <ProjectDrawerBody
            key={projectId}
            tab={tab}
            onTabChange={onTabChange}
            projectId={projectId}
            onOpen={onOpen}
            onEdit={onEdit}
            onEditRenewal={onEditRenewal}
          />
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

function ProjectDrawerBody({
  tab,
  onTabChange,
  projectId,
  onOpen,
  onEditRenewal,
  onEdit,
}: DrawerTabs & {
  projectId: string;
  onOpen?: (id: string) => void;
  onEditRenewal: (draft: RenewalDraft) => void;
}) {
  const { me } = useRouteContext({ from: "/_authed" });
  const query = useQuery(projectDetailQueryOptions(projectId));
  const wide = useWideScreen();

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

  // 404 = project tidak ada, sudah dihapus, atau milik tim di luar pilihan.
  // Pilihan tim tidak diganti otomatis (Req 3.8).
  if (query.error instanceof ApiError && query.error.status === 404) {
    return <ProjectNotFound me={me} />;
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
      <SheetHeader className="flex-row flex-wrap items-start justify-between gap-x-3 gap-y-2 px-4 pt-4 pr-14 pb-3 sm:pl-6">
        <div className="min-w-0 flex-1 basis-44 space-y-1">
          <SheetTitle className="text-xl leading-8 tracking-tight [overflow-wrap:anywhere] sm:text-2xl">
            {project.project_name || project.customer.name}
          </SheetTitle>
          <SheetDescription className="[overflow-wrap:anywhere]">
            {project.project_name && (
              <span className="block text-foreground">
                {project.customer.name}
              </span>
            )}
            {project.products
              .map((p) => (p.active ? p.name : `${p.name} (nonaktif)`))
              .join(", ")}
            {project.is_bundle ? " (Bundle)" : ""}
          </SheetDescription>
        </div>
        {project.can_edit ? (
          <Button size="sm" onClick={() => onEdit(project)}>
            <Pencil aria-hidden />
            Edit project
          </Button>
        ) : (
          <span
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground sm:min-h-8"
            title="Anda tidak memiliki izin untuk mengedit project ini."
          >
            <LockKeyhole aria-hidden className="size-3.5" /> Hanya baca
          </span>
        )}
      </SheetHeader>
      <Tabs
        value={tab}
        onValueChange={(value) => onTabChange(value as ProjectTab)}
        className="min-h-0 flex-1 gap-0 px-4 sm:px-6"
      >
        <TabsList
          aria-label="Informasi project"
          variant={wide ? "line" : "default"}
          className={
            wide
              ? "w-full shrink-0 justify-between border-b px-0 [&>button]:flex-none [&>button]:px-0.5 [&>button]:text-muted-foreground [&>button[data-state=active]]:text-foreground [&>button]:after:bg-primary"
              : "h-auto! w-full shrink-0 flex-wrap justify-start [&>button]:h-9 [&>button]:flex-auto [&>button]:px-1 [&>button]:text-xs"
          }
        >
          <TabsTrigger value="detail">Detail</TabsTrigger>
          <TabsTrigger value="updates">Perkembangan</TabsTrigger>
          <TabsTrigger value="history">Riwayat perubahan</TabsTrigger>
          <TabsTrigger value="comments">Komentar</TabsTrigger>
          <TabsTrigger value="attachments">Lampiran</TabsTrigger>
        </TabsList>
        <div
          key={tab}
          className="-mx-4 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-5 pb-8 sm:-mx-6 sm:px-6"
        >
          <TabsContent value="detail" className="flex flex-col gap-5">
            <ProjectSummary project={project} />
            <DealSuggestions
              project={project}
              onOpen={onOpen}
              onEditRenewal={onEditRenewal}
            />
            <NextStepsSection projectId={project.id} />
            {project.notes && (
              <section className="space-y-1.5">
                <h3 className="font-semibold text-base">Catatan</h3>
                <p className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">
                  {project.notes}
                </p>
              </section>
            )}
            <ProjectDivisions project={project} onLeft={onOpen} />
            <div className="divide-y border-y">
              <DealDetails project={project} />
              <ProjectTimeline project={project} />
            </div>
          </TabsContent>
          <TabsContent value="updates" className="min-w-0">
            <ProjectUpdates key={project.id} projectId={project.id} />
          </TabsContent>
          <TabsContent value="history">
            <ProjectHistory
              projectId={project.id}
              currency={project.deal_currency}
            />
          </TabsContent>
          <TabsContent value="comments">
            <ProjectComments projectId={project.id} />
          </TabsContent>
          <TabsContent value="attachments">
            <ProjectAttachments projectId={project.id} />
          </TabsContent>
        </div>
      </Tabs>
    </>
  );
}

function ProjectSummary({ project }: { project: ProjectDetailView }) {
  const sameStatus =
    (project.current_stage === "close_won" &&
      project.funnel_status === "won") ||
    (project.current_stage === "close_lost" &&
      project.funnel_status === "lost");
  return (
    <section
      aria-label="Ringkasan project"
      className="flex flex-col gap-5 text-sm"
    >
      <div className="surface-hero flex flex-col gap-4 rounded-xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-muted-foreground text-xs">Nilai deal</p>
            <p className="mt-1 font-semibold text-2xl tabular-nums leading-tight tracking-tight [overflow-wrap:anywhere] sm:text-3xl">
              {formatDealValue(project.deal_value, project.deal_currency)}
            </p>
          </div>
          <SharedDealBadge project={project} />
        </div>
        <dl className="flex flex-wrap gap-x-5 gap-y-3 [&>div]:flex-auto max-[390px]:flex-col max-[390px]:gap-y-2 max-[390px]:[&>div]:flex-row max-[390px]:[&>div]:items-center max-[390px]:[&>div]:justify-between max-[390px]:[&>div]:gap-2">
          {project.current_stage && (
            <Field label="Stage">
              <StageChip stage={project.current_stage} />
            </Field>
          )}
          {!sameStatus && (
            <Field label="Status funnel">
              {FUNNEL_STATUS_LABELS[project.funnel_status]}
            </Field>
          )}
          {project.closed_on ? (
            <Field
              label={
                project.funnel_status === "dropped" ? "Dihentikan" : "Ditutup"
              }
            >
              {formatTanggal(project.closed_on)}
            </Field>
          ) : project.target_close_month ? (
            <Field label="Target close">
              {formatTargetClose(project.target_close_month)}
            </Field>
          ) : null}
        </dl>
      </div>
      <dl className="grid grid-cols-2 gap-x-5 gap-y-4">
        <Field label="Pemilik">{project.owner.full_name}</Field>
        <Field label="Tim">{project.tenant.name}</Field>
        {project.deal_type && (
          <Field label="Jenis deal">
            {DEAL_TYPE_LABELS[project.deal_type]}
          </Field>
        )}
        {project.last_update !== project.closed_on && (
          <Field
            label={
              project.stages.length
                ? "Tanggal stage terakhir"
                : "Tanggal dibuat"
            }
          >
            {formatTanggal(project.last_update)}
            {project.is_stale && (
              <AgingCell value={project.days_since_update} flag />
            )}
          </Field>
        )}
        {project.is_poc_too_long && project.aging_poc !== null && (
          <Field label="Durasi POC">
            <AgingCell value={project.aging_poc} flag />
          </Field>
        )}
      </dl>
    </section>
  );
}

function DealDetails({ project }: { project: ProjectDetailView }) {
  return (
    <Disclosure label="Rincian deal" className="open:pb-4">
      <dl className="mt-2 grid grid-cols-2 gap-x-5 gap-y-4 text-sm">
        {project.closed_on && project.target_close_month && (
          <Field label="Target close">
            {formatTargetClose(project.target_close_month)}
          </Field>
        )}
        {project.deal_reg ? (
          <Field label="Registrasi deal">{project.deal_reg}</Field>
        ) : null}
        {project.license_end ? (
          <Field label="Lisensi berakhir">
            {formatTanggal(project.license_end)}
          </Field>
        ) : null}
        {project.poc_start ? (
          <Field label="Periode POC">
            {formatTanggal(project.poc_start)} –{" "}
            {project.poc_end ? formatTanggal(project.poc_end) : "berjalan"}
          </Field>
        ) : null}
        {project.aging_poc !== null && !project.is_poc_too_long ? (
          <Field label="Durasi POC">{project.aging_poc} hari</Field>
        ) : null}
        {project.poc_result ? (
          <Field label="Status POC">
            <PocResultBadge result={project.poc_result} />
          </Field>
        ) : null}
        {project.sales_person ? (
          <Field label="Sales">{project.sales_person.name}</Field>
        ) : null}
        {project.sales_division ? (
          <Field label="Divisi">{project.sales_division.code}</Field>
        ) : null}
        {project.distributor ? (
          <Field label="Distributor">{project.distributor}</Field>
        ) : null}
        <Field label="BANT">{project.bant_total}</Field>
        <Field label="Usia project">{project.aging_card} hari</Field>
        {!project.is_closed &&
        !project.is_stale &&
        project.stages.length > 0 &&
        project.days_since_update !== null ? (
          <Field label="Sejak stage terakhir">
            {project.days_since_update} hari
          </Field>
        ) : null}
        <Field label="ID project" wide>
          <code className="select-all text-xs">{project.id}</code>
        </Field>
      </dl>
    </Disclosure>
  );
}

function Field({
  label,
  children,
  wide,
}: {
  label: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className={
        wide ? "col-span-2 flex flex-col gap-0.5" : "flex flex-col gap-0.5"
      }
    >
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium tabular-nums [overflow-wrap:anywhere]">
        {children}
      </dd>
    </div>
  );
}

/** Riwayat stage project, tanggal terbaru di atas. Stage diubah lewat form project. */
function ProjectTimeline({ project }: { project: ProjectDetailView }) {
  const stages = [...project.stages].sort((a, b) =>
    b.date.localeCompare(a.date),
  );
  if (!stages.length) return null;
  return (
    <Disclosure label="Riwayat stage">
      <ol className="mt-2 divide-y">
        {stages.map((stage) => (
          <li key={stage.id}>
            <StageEntry stage={stage} />
          </li>
        ))}
      </ol>
    </Disclosure>
  );
}

function StageEntry({ stage }: { stage: ProjectStageView }) {
  return (
    <div className="flex items-center justify-between gap-2 py-2">
      <StageChip stage={stage.stage} />
      <span className="text-muted-foreground text-xs tabular-nums">
        {formatTanggal(stage.date)}
      </span>
    </div>
  );
}

/** Link dari email atau rekan bisa menuju deal di tim yang sedang tidak dipilih. */
function ProjectNotFound({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const teams = me.tenants.access.map((team) => team.id);
  const hasMore = teams.some((id) => !getSelected().includes(id));
  const widen = useMutation({
    mutationFn: async () => {
      await saveTenantSelection(queryClient, teams);
      await router.invalidate();
    },
    onError: toastApiError,
  });

  return (
    <>
      <SheetHeader>
        <SheetTitle>Project tidak ditemukan</SheetTitle>
        <SheetDescription>
          {hasMore
            ? "Project ini tidak ada di tim yang sedang dipilih, atau sudah dihapus."
            : "Project ini sudah dihapus, atau Anda tidak punya akses."}
        </SheetDescription>
      </SheetHeader>
      {hasMore ? (
        <div className="px-4">
          <Button
            variant="outline"
            disabled={widen.isPending}
            onClick={() => widen.mutate()}
          >
            {widen.isPending ? "Mencari..." : "Cari di semua tim saya"}
          </Button>
        </div>
      ) : null}
    </>
  );
}
