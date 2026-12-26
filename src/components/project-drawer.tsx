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
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { AgingCell } from "@/components/aging-cell";
import { DealSuggestions } from "@/components/deal-suggestions";
import {
  FunnelStatusBadge,
  SharedDealBadge,
} from "@/components/funnel-status-badge";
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
import { ApiError, toastApiError } from "@/lib/api-error";
import { saveTenantSelection } from "@/lib/me";
import {
  PROJECT_TABS,
  type ProjectTab,
  projectDetailQueryOptions,
} from "@/lib/projects";
import { getSelected } from "@/lib/tenant-selection";

type DrawerTabs = {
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
      <SheetContent className="w-full gap-0 overflow-y-auto bg-card-solid sm:max-w-xl">
        {projectId ? (
          <ProjectDrawerBody
            key={projectId}
            tab={tab}
            onTabChange={onTabChange}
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
  tab,
  onTabChange,
  projectId,
  onOpen,
  onEditRenewal,
}: DrawerTabs & {
  projectId: string;
  onOpen?: (id: string) => void;
  onEditRenewal: (draft: RenewalDraft) => void;
}) {
  const { me } = useRouteContext({ from: "/_authed" });
  const query = useQuery(projectDetailQueryOptions(projectId));
  const tabs = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!query.data) return;
    const list = tabs.current;
    const selected =
      list?.querySelectorAll<HTMLElement>('[role="tab"]')[
        PROJECT_TABS.indexOf(tab)
      ];
    if (list && selected && list.scrollWidth > list.clientWidth) {
      const rect = selected.getBoundingClientRect();
      list.scrollLeft +=
        rect.left -
        list.getBoundingClientRect().left -
        (list.clientWidth - rect.width) / 2;
    }
  }, [tab, query.data]);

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
      <SheetHeader className="gap-1 px-4 pt-5 pr-12 sm:pl-6">
        <SheetTitle className="text-xl tracking-tight [overflow-wrap:anywhere]">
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
      </SheetHeader>
      <Tabs
        value={tab}
        onValueChange={(value) => onTabChange(value as ProjectTab)}
        className="min-h-0 flex-1 gap-4 px-4 sm:px-6"
      >
        <TabsList
          ref={tabs}
          aria-label="Informasi project"
          className="w-full shrink-0 justify-start overflow-x-auto [scrollbar-width:thin] [&>button]:flex-auto [&>button]:px-1 max-sm:[&>button]:text-xs"
        >
          <TabsTrigger value="detail">Detail</TabsTrigger>
          <TabsTrigger value="updates">Update</TabsTrigger>
          <TabsTrigger value="history">Riwayat</TabsTrigger>
          <TabsTrigger value="comments">Komentar</TabsTrigger>
          <TabsTrigger value="attachments">Lampiran</TabsTrigger>
        </TabsList>
        <div
          key={tab}
          className="-mx-3 min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-6"
        >
          <TabsContent value="detail" className="flex flex-col gap-5">
            <ProjectSummary project={project} />
            <DealSuggestions
              project={project}
              onOpen={onOpen}
              onEditRenewal={onEditRenewal}
            />
            <NextStepsSection projectId={project.id} />
            <ProjectDivisions project={project} onLeft={onOpen} />
            <ProjectTimeline project={project} />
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
    <section className="flex flex-col gap-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-2xl tabular-nums tracking-tight">
          {formatDealValue(project.deal_value, project.deal_currency)}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {project.current_stage ? (
            <StageChip stage={project.current_stage} />
          ) : null}
          {!sameStatus ? (
            <FunnelStatusBadge status={project.funnel_status} />
          ) : null}
          <SharedDealBadge project={project} />
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        <Field label="Pemilik">{project.owner.full_name}</Field>
        <Field label="Tim">{project.tenant.name}</Field>
        {project.deal_type ? (
          <Field label="Jenis deal">
            {DEAL_TYPE_LABELS[project.deal_type]}
          </Field>
        ) : null}
        {project.target_close_month ? (
          <Field label="Target close">
            {formatTargetClose(project.target_close_month)}
          </Field>
        ) : null}
        <Field label="Terakhir diperbarui">
          {formatTanggal(project.last_update)}
          {project.is_stale ? (
            <AgingCell value={project.days_since_update} flag />
          ) : null}
        </Field>
        {project.closed_on ? (
          <Field
            label={
              project.funnel_status === "dropped" ? "Dihentikan" : "Ditutup"
            }
          >
            {formatTanggal(project.closed_on)}
          </Field>
        ) : null}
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
        {project.aging_poc !== null ? (
          <Field label="Durasi POC">
            <AgingCell
              value={project.aging_poc}
              flag={project.is_poc_too_long}
            />
          </Field>
        ) : null}
        {project.poc_result ? (
          <Field label="Status POC">
            <PocResultBadge result={project.poc_result} />
          </Field>
        ) : null}
      </dl>
      {project.notes ? (
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
          {project.notes}
        </p>
      ) : null}
      <Disclosure label="Rincian deal" className="border-y open:pb-3">
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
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
          {!project.is_stale && project.days_since_update !== null ? (
            <Field label="Sejak pembaruan">
              {project.days_since_update} hari
            </Field>
          ) : null}
          <Field label="ID project" wide>
            <code className="select-all text-xs">{project.id}</code>
          </Field>
        </dl>
      </Disclosure>
    </section>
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
      <dd className="tabular-nums [overflow-wrap:anywhere]">{children}</dd>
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
