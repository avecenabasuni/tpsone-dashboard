import { DEAL_TYPE_LABELS, targetCloseQuarter } from "@shared/deal-fields";
import { formatDealValue, formatTanggal } from "@shared/format";
import { dealParticipant } from "@shared/project-owners";
import { TENANT_DIVISIONS } from "@shared/tenant";
import type {
  MeResponse,
  ProjectDetailView,
  ProjectStageView,
  RenewalDraft,
} from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouteContext, useRouter } from "@tanstack/react-router";
import { ArrowRight, LockKeyhole, Pencil } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { AgingCell } from "@/components/aging-cell";
import { DealSuggestions } from "@/components/deal-suggestions";
import { FunnelStatusBadge } from "@/components/funnel-status-badge";
import { ProfileName } from "@/components/member-profile";
import { NextStepsSection } from "@/components/next-steps";
import {
  PanelField,
  PanelPeople,
  PanelPerson,
  PanelTabs,
  panelFieldGrid,
  panelTabViewport,
} from "@/components/panel-patterns";
import { PocResultBadge } from "@/components/poc-result-badge";
import { ProductLogo } from "@/components/product-logo";
import { ProjectAttachments } from "@/components/project-attachments";
import { ProjectComments } from "@/components/project-comments";
import { ProjectHistory } from "@/components/project-history";
import { ProjectUpdates } from "@/components/project-updates";
import { QueryError } from "@/components/query-error";
import { StageChip } from "@/components/stage-chip";
import { TargetClose } from "@/components/target-close";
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
import { Tabs, TabsContent, TabsTrigger } from "@/components/ui/tabs";
import { ApiError, toastApiError } from "@/lib/api-error";
import { saveTenantSelection } from "@/lib/me";
import {
  PIC_LABELS,
  PROJECT_LABELS,
  SALES_PIC_LABEL,
} from "@/lib/project-labels";
import { type ProjectTab, projectDetailQueryOptions } from "@/lib/projects";
import { serviceLabels } from "@/lib/renewals";
import { getSelected } from "@/lib/tenant-selection";
import { SalesProfile } from "./sales-profile";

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
  // Keep the last committed body only for Radix's exit. The route scope
  // remounts immediately on tenant/permission changes.
  const last = useRef<{ id: string; tab: ProjectTab } | null>(null);
  useLayoutEffect(() => {
    if (projectId) last.current = { id: projectId, tab };
  }, [projectId, tab]);
  const visible = projectId ? { id: projectId, tab } : last.current;
  return (
    <Sheet
      open={projectId !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        inert={!projectId}
        onAnimationEnd={(event) => {
          if (!projectId && event.target === event.currentTarget)
            last.current = null;
        }}
        className="w-full gap-0 overflow-y-auto sm:max-w-xl"
      >
        {visible && (
          <ProjectDrawerBody
            key={visible.id}
            tab={visible.tab}
            onTabChange={onTabChange}
            projectId={visible.id}
            onOpen={onOpen}
            onEdit={onEdit}
            onEditRenewal={onEditRenewal}
          />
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

  if (query.isPending) {
    return (
      <>
        <SheetHeader>
          <SheetTitle>Detail Project</SheetTitle>
          <SheetDescription role="status">
            Memuat detail project…
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-2 px-4 sm:px-6">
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
          <SheetTitle>Detail Project</SheetTitle>
          <SheetDescription className="sr-only">
            Detail project belum tersedia.
          </SheetDescription>
        </SheetHeader>
        <div className="px-4 sm:px-6">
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
      <SheetHeader className="panel-cover max-h-[35dvh] overflow-y-auto overscroll-contain flex-row flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-44 space-y-1">
          <SheetTitle>
            {project.project_name || (
              <Link
                to="/funnel"
                search={{ q: project.customer.name }}
                className="panel-data-link"
                title="Cari customer di Funnel"
              >
                {project.customer.name}
              </Link>
            )}
          </SheetTitle>
          <SheetDescription className="[overflow-wrap:anywhere]">
            {project.project_name && (
              <span className="block text-foreground">
                <Link
                  to="/funnel"
                  search={{ q: project.customer.name }}
                  className="panel-data-link"
                  title="Cari customer di Funnel"
                >
                  {project.customer.name}
                </Link>
              </span>
            )}
            {project.products.length === 0
              ? "Belum ada produk"
              : project.products.map((p, index) => (
                  <span key={p.id}>
                    {index > 0 && " "}
                    {p.active ? (
                      <Link
                        to="/funnel"
                        search={{ product: p.id }}
                        className="panel-data-link"
                        title="Filter Funnel berdasarkan produk"
                      >
                        <ProductLogo name={p.name} />
                        {p.name}
                      </Link>
                    ) : (
                      <>
                        <ProductLogo name={p.name} />
                        {p.name} (nonaktif)
                      </>
                    )}
                  </span>
                ))}
            {project.products.length > 0 && project.is_bundle
              ? " (Bundle)"
              : ""}
          </SheetDescription>
        </div>
        {project.can_edit ? (
          <Button size="sm" onClick={() => onEdit(project)}>
            <Pencil aria-hidden />
            Edit project
          </Button>
        ) : (
          <span
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground min-h-8"
            title="Anda tidak memiliki izin untuk mengedit project ini."
          >
            <LockKeyhole aria-hidden className="size-3.5" /> Hanya Baca
          </span>
        )}
      </SheetHeader>
      <Tabs
        value={tab}
        onValueChange={(value) => onTabChange(value as ProjectTab)}
        className="min-h-0 flex-1 gap-0 px-4 sm:px-6"
      >
        <PanelTabs
          aria-label="Informasi Project"
          className="max-sm:[&>button]:px-1"
        >
          <TabsTrigger value="detail">Detail</TabsTrigger>
          <TabsTrigger value="updates">Perkembangan</TabsTrigger>
          <TabsTrigger value="history">Riwayat Perubahan</TabsTrigger>
          <TabsTrigger value="comments">Komentar</TabsTrigger>
          <TabsTrigger value="attachments">Lampiran</TabsTrigger>
        </PanelTabs>
        <div key={tab} className={panelTabViewport}>
          <TabsContent value="detail" className="flex flex-col gap-4">
            <ProjectSummary project={project} />
            <DealSuggestions
              project={project}
              onOpen={onOpen}
              onEditRenewal={onEditRenewal}
            />
            <NextStepsSection projectId={project.id} />
            {project.notes && (
              <section className="space-y-2">
                <h3 className="font-semibold text-base">Catatan</h3>
                <p className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">
                  {project.notes}
                </p>
              </section>
            )}
            <div className="space-y-1">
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

const summaryLink =
  "panel-data-link inline-flex min-h-11 items-center min-[391px]:-my-2";

function ProjectSummary({ project }: { project: ProjectDetailView }) {
  const sameStatus =
    (project.current_stage === "close_won" &&
      project.funnel_status === "won") ||
    (project.current_stage === "close_lost" &&
      project.funnel_status === "lost");
  return (
    <section
      aria-label="Ringkasan Project"
      className="flex flex-col gap-4 text-sm"
    >
      <div className="flex flex-col gap-4">
        <div className="min-w-0">
          <p className="text-muted-foreground text-xs">
            {PROJECT_LABELS.deal_value}
          </p>
          <p className="mt-1 font-semibold text-2xl tabular-nums leading-tight tracking-tight [overflow-wrap:anywhere] sm:text-3xl">
            {formatDealValue(project.deal_value, project.deal_currency)}
          </p>
        </div>
        <dl className="flex flex-wrap gap-x-5 gap-y-3 [&>div]:flex-auto max-[390px]:flex-col max-[390px]:gap-y-1 max-[390px]:[&>div]:flex-row max-[390px]:[&>div]:items-center max-[390px]:[&>div]:justify-between max-[390px]:[&>div]:gap-2">
          {project.current_stage && (
            <PanelField label="Stage">
              <Link
                to="/funnel"
                search={{ stage: project.current_stage }}
                className={summaryLink}
                title="Filter Funnel berdasarkan stage"
              >
                <StageChip stage={project.current_stage} />
              </Link>
            </PanelField>
          )}
          {!sameStatus && (
            <PanelField label={PROJECT_LABELS.funnel_status}>
              <Link
                to="/funnel"
                search={{ funnel_status: project.funnel_status }}
                className={summaryLink}
                title="Filter Funnel berdasarkan status"
              >
                <FunnelStatusBadge status={project.funnel_status} />
              </Link>
            </PanelField>
          )}
          {project.closed_on ? (
            <PanelField
              label={
                project.funnel_status === "dropped" ? "Dihentikan" : "Ditutup"
              }
            >
              <Link
                to="/funnel"
                search={{
                  closed_quarter:
                    targetCloseQuarter(project.closed_on.slice(0, 7)) ??
                    undefined,
                  funnel_status: project.funnel_status,
                }}
                className={summaryLink}
                title="Lihat deal dengan status dan kuartal penutupan yang sama"
              >
                {formatTanggal(project.closed_on)}
              </Link>
            </PanelField>
          ) : project.target_close_month ? (
            <PanelField label={PROJECT_LABELS.target_close_month}>
              <Link
                to="/funnel"
                search={{
                  target_quarter:
                    targetCloseQuarter(project.target_close_month) ?? undefined,
                }}
                className={summaryLink}
                title="Filter Funnel berdasarkan kuartal target close"
              >
                <TargetClose value={project.target_close_month} />
              </Link>
            </PanelField>
          ) : null}
        </dl>
      </div>
      <PanelPeople>
        {TENANT_DIVISIONS.map((role) => {
          const participant = dealParticipant(project, role);
          return (
            <PanelPerson
              key={role}
              roleLabel={PIC_LABELS[role]}
              name={participant?.owner.full_name}
              nameContent={
                participant && <ProfileName person={participant.owner} />
              }
              team={participant?.tenant.name}
            />
          );
        })}
        {project.sales_person && (
          <PanelPerson
            name={project.sales_person.name}
            roleLabel={SALES_PIC_LABEL}
            nameContent={
              <SalesProfile
                {...project.sales_person}
                divisionId={project.sales_division?.id}
              />
            }
          />
        )}
      </PanelPeople>
      <dl className={`${panelFieldGrid} empty:hidden`}>
        {project.deal_type && (
          <PanelField label={PROJECT_LABELS.deal_type}>
            <Link
              to="/funnel"
              search={{ deal_type: project.deal_type }}
              className="panel-data-link"
              title="Filter Funnel berdasarkan jenis deal"
            >
              {DEAL_TYPE_LABELS[project.deal_type]}
            </Link>
          </PanelField>
        )}
        {project.quotation_sent_on && (
          <PanelField label={PROJECT_LABELS.quotation_sent_on}>
            {formatTanggal(project.quotation_sent_on)}
          </PanelField>
        )}
        {project.last_update !== project.closed_on && (
          <PanelField
            label={
              project.stages.length
                ? "Tanggal Stage Terakhir"
                : "Tanggal Dibuat"
            }
          >
            {formatTanggal(project.last_update)}
            {project.is_stale && (
              <AgingCell value={project.days_since_update} flag />
            )}
          </PanelField>
        )}
        {project.is_poc_too_long && project.aging_poc !== null && (
          <PanelField label="Durasi POC">
            <Link
              to="/funnel"
              search={{ focus: "poc" }}
              className="panel-data-link"
              title="Lihat POC yang perlu perhatian"
            >
              <AgingCell value={project.aging_poc} flag />
            </Link>
          </PanelField>
        )}
      </dl>
      {!!project.renewal_entries?.length && (
        <section>
          <h3 className="mb-2 text-base font-semibold leading-snug">
            Kontrak Terkait
          </h3>
          <ul className="space-y-1">
            {project.renewal_entries.map((row) => (
              <li key={row.id}>
                <Link
                  to="/renewals"
                  search={{ contract: row.id }}
                  className="radar-action-row -mx-2 flex items-center gap-2 p-2 [overflow-wrap:anywhere]"
                >
                  <ProductLogo name={row.product} />
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <span className="font-semibold">{row.product}</span>
                      <span className="text-xs text-muted-foreground">
                        {serviceLabels[row.kind]}
                      </span>
                    </span>
                    <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                      {row.contract_number && (
                        <span>{row.contract_number}</span>
                      )}
                      <span>
                        {row.pending && project.funnel_status === "won"
                          ? "Menunggu tanggal periode baru"
                          : (row.pending
                              ? "Periode lama berakhir "
                              : "Berakhir ") + formatTanggal(row.ends_on)}
                      </span>
                    </span>
                  </span>
                  <ArrowRight
                    aria-hidden
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}

function DealDetails({ project }: { project: ProjectDetailView }) {
  return (
    <Disclosure label="Rincian Deal" className="open:pb-4">
      <dl className={`mt-2 ${panelFieldGrid}`}>
        {project.closed_on && project.target_close_month && (
          <PanelField label={PROJECT_LABELS.target_close_month}>
            <Link
              to="/funnel"
              search={{
                target_quarter:
                  targetCloseQuarter(project.target_close_month) ?? undefined,
              }}
              className="panel-data-link"
              title="Filter Funnel berdasarkan kuartal target close"
            >
              <TargetClose value={project.target_close_month} />
            </Link>
          </PanelField>
        )}
        {project.deal_reg ? (
          <PanelField label={PROJECT_LABELS.deal_reg}>
            {project.deal_reg}
          </PanelField>
        ) : null}
        {project.license_end ? (
          <PanelField label={PROJECT_LABELS.license_end}>
            {formatTanggal(project.license_end)}
          </PanelField>
        ) : null}
        {project.poc_start ? (
          <PanelField label="Periode POC">
            {formatTanggal(project.poc_start)} –{" "}
            {project.poc_end ? formatTanggal(project.poc_end) : "berjalan"}
          </PanelField>
        ) : null}
        {project.aging_poc !== null && !project.is_poc_too_long ? (
          <PanelField label="Durasi POC">{project.aging_poc} hari</PanelField>
        ) : null}
        {project.poc_result ? (
          <PanelField label={PROJECT_LABELS.poc_result}>
            <PocResultBadge result={project.poc_result} />
          </PanelField>
        ) : null}
        {project.sales_division ? (
          <PanelField label={PROJECT_LABELS.sales_division_id}>
            <Link
              to="/funnel"
              search={{ division: project.sales_division.id }}
              className="panel-data-link"
              title="Filter Funnel berdasarkan divisi Sales"
            >
              {project.sales_division.code}
            </Link>
          </PanelField>
        ) : null}
        {project.distributor ? (
          <PanelField label="Distributor">{project.distributor}</PanelField>
        ) : null}
        <PanelField label="BANT">{project.bant_total}</PanelField>
        <PanelField label="Usia Project">{project.aging_card} hari</PanelField>
        {!project.is_closed &&
        !project.is_stale &&
        project.stages.length > 0 &&
        project.days_since_update !== null ? (
          <PanelField label="Sejak Stage Terakhir">
            {project.days_since_update} hari
          </PanelField>
        ) : null}
        <PanelField label="ID Project" wide>
          <code className="select-all text-xs">{project.id}</code>
        </PanelField>
      </dl>
    </Disclosure>
  );
}

/** Riwayat stage project, tanggal terbaru di atas. Stage diubah lewat form project. */
function ProjectTimeline({ project }: { project: ProjectDetailView }) {
  const stages = [...project.stages].sort((a, b) =>
    b.date.localeCompare(a.date),
  );
  if (!stages.length) return null;
  return (
    <Disclosure label="Riwayat Stage">
      <ol className="mt-2 space-y-1">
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
    <Link
      to="/funnel"
      search={{ stage: stage.stage }}
      className="radar-action-row -mx-2 flex flex-wrap items-center justify-between gap-2 px-2"
      title="Filter Funnel berdasarkan stage"
    >
      <StageChip stage={stage.stage} />
      <span className="text-muted-foreground text-xs tabular-nums">
        {formatTanggal(stage.date)}
      </span>
    </Link>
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
            ? "Coba cari project ini di semua tim Anda."
            : "Project mungkin sudah dihapus atau Anda tidak memiliki akses."}
        </SheetDescription>
      </SheetHeader>
      {hasMore ? (
        <div className="px-4 sm:px-6">
          <Button
            variant="outline"
            disabled={widen.isPending}
            onClick={() => widen.mutate()}
          >
            {widen.isPending ? "Mencari…" : "Cari di semua tim saya"}
          </Button>
        </div>
      ) : null}
    </>
  );
}
