import { DEAL_TYPE_LABELS, formatTargetClose } from "@shared/deal-fields";
import { formatDealValue, formatTanggal } from "@shared/format";
import type {
  MeResponse,
  ProjectDetailView,
  ProjectStageView,
  RenewalDraft,
} from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouteContext, useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { AgingCell } from "@/components/aging-cell";
import { DealSuggestions } from "@/components/deal-suggestions";
import {
  FunnelStatusBadge,
  SharedDealBadge,
} from "@/components/funnel-status-badge";
import { PocResultBadge } from "@/components/poc-result-badge";
import { BundleBadge, ProductBadge } from "@/components/product-badge";
import { ProjectAttachments } from "@/components/project-attachments";
import { ProjectComments } from "@/components/project-comments";
import { ProjectDivisions } from "@/components/project-divisions";
import { ProjectHistory } from "@/components/project-history";
import { ProjectUpdates } from "@/components/project-updates";
import { QueryError } from "@/components/query-error";
import { StageChip } from "@/components/stage-chip";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApiError, toastApiError } from "@/lib/api-error";
import { saveTenantSelection } from "@/lib/me";
import { projectDetailQueryOptions } from "@/lib/projects";
import { getSelected } from "@/lib/tenant-selection";

/**
 * Detail project dalam panel samping. Dibuka lewat `?project=<id>`. Stage
 * diubah lewat form project, sehingga timeline di sini hanya untuk dibaca.
 * Tab Update juga menampilkan aktivitas yang ditautkan dari halaman Aktivitas.
 */
export function ProjectDrawer({
  projectId,
  onClose,
  onOpen,
  onEditRenewal,
}: {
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
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {projectId ? (
          <ProjectDrawerBody
            projectId={projectId}
            onOpen={onOpen}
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
  projectId,
  onOpen,
  onEditRenewal,
}: {
  projectId: string;
  onOpen?: (id: string) => void;
  onEditRenewal: (draft: RenewalDraft) => void;
}) {
  const { me } = useRouteContext({ from: "/_authed" });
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
      <SheetHeader>
        <SheetTitle>{project.customer.name}</SheetTitle>
        <SheetDescription>Owner {project.owner.full_name}</SheetDescription>
      </SheetHeader>
      <Tabs defaultValue="detail" className="gap-4 px-4 pb-6">
        <TabsList className="w-full justify-start overflow-x-auto [&>button]:px-2">
          <TabsTrigger value="detail">Detail</TabsTrigger>
          {me.permissions.projectIntelligence && (
            <TabsTrigger value="updates">Update</TabsTrigger>
          )}
          <TabsTrigger value="history">Riwayat</TabsTrigger>
          <TabsTrigger value="comments">Komentar</TabsTrigger>
          <TabsTrigger value="attachments">Lampiran</TabsTrigger>
        </TabsList>
        <TabsContent value="detail" className="flex flex-col gap-6">
          <DealSuggestions
            project={project}
            onOpen={onOpen}
            onEditRenewal={onEditRenewal}
          />
          <ProjectSummary project={project} />
          <ProjectDivisions project={project} onLeft={onOpen} />
          <ProjectTimeline project={project} />
        </TabsContent>
        {me.permissions.projectIntelligence && (
          <TabsContent value="updates" className="min-w-0">
            <ProjectUpdates projectId={project.id} />
          </TabsContent>
        )}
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
      </Tabs>
    </>
  );
}

function ProjectSummary({ project }: { project: ProjectDetailView }) {
  return (
    <section className="flex flex-col gap-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <FunnelStatusBadge status={project.funnel_status} />
        <StageChip stage={project.current_stage} />
        <SharedDealBadge project={project} />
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
        <Field label="Deal value">
          {formatDealValue(project.deal_value, project.deal_currency)}
        </Field>
        <Field label="BANT">{project.bant_total}</Field>
        <Field label="Jenis deal">
          {project.deal_type ? DEAL_TYPE_LABELS[project.deal_type] : "—"}
        </Field>
        <Field label="Target close">
          {project.target_close_month
            ? formatTargetClose(project.target_close_month)
            : "—"}
        </Field>
        <Field label="Distributor">{project.distributor ?? "—"}</Field>
        <Field label="Deal reg">{project.deal_reg ?? "—"}</Field>
        <Field label="Lisensi berakhir">
          {project.license_end ? formatTanggal(project.license_end) : "—"}
        </Field>
        <Field label="Sales">
          {project.sales_person
            ? `${project.sales_person.name}${project.sales_division ? ` · ${project.sales_division.code}` : ""}`
            : "—"}
        </Field>
        <Field label="Last Update">{formatTanggal(project.last_update)}</Field>
        {project.closed_on ? (
          <Field
            label={project.funnel_status === "dropped" ? "Di-drop" : "Ditutup"}
          >
            {formatTanggal(project.closed_on)}
          </Field>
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
        <p className="whitespace-pre-wrap rounded-lg bg-raised p-4">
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

/** Riwayat stage project, tanggal terbaru di atas. Stage diubah lewat form project. */
function ProjectTimeline({ project }: { project: ProjectDetailView }) {
  const stages = [...project.stages].sort((a, b) =>
    b.date.localeCompare(a.date),
  );
  return (
    <section className="flex flex-col gap-3">
      <h3 className="font-medium">Timeline stage</h3>
      {stages.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Belum ada stage untuk project ini.
        </p>
      ) : (
        <ol className="flex flex-col gap-2">
          {stages.map((stage) => (
            <li key={stage.id}>
              <StageEntry stage={stage} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function StageEntry({ stage }: { stage: ProjectStageView }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg bg-raised p-3">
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
