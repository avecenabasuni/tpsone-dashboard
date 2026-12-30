// Dashboard TPS: sisi teknis produk. Fokusnya POC, beban kerja, aktivitas, dan
// sertifikasi; tidak ada angka uang di sini.
import { formatNumber, formatTanggal } from "@shared/format";
import { stageOf } from "@shared/stages";
import type { DashboardPoc, TechnicalReport } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowUpRight, Award, Clock, FlaskConical } from "lucide-react";
import type { BarItem } from "@/components/charts/bar-list";
import { BarList } from "@/components/charts/bar-list";
import { DataPopover } from "@/components/charts/data-popup";
import { ProductLogo, ProductNames } from "@/components/product-logo";
import { QueryError } from "@/components/query-error";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useReportTeams } from "@/hooks/use-report-teams";
import { activityTypesQueryOptions } from "@/lib/activities";
import { activityLabel } from "@/lib/activity-label";
import { technicalQueryOptions } from "@/lib/dashboard-data";
import { buildTasks } from "@/lib/dashboard-insights";
import { REPORT_LABELS } from "@/lib/dashboard-labels";
import {
  compare,
  type DashboardScope,
  dealSearch,
  percentText,
  quarterKey,
  quarterLabel,
  ratio,
} from "@/lib/dashboard-views";
import { currentMonth } from "@/lib/report-month";
import { reportQueryOptions } from "@/lib/reports";
import { cn } from "@/lib/utils";
import type { AttentionItem } from "./attention-panel";
import type { DivisionDashboardProps } from "./commercial-dashboard";
import { CARD_LINK, DashboardCard, dashboardPair } from "./dashboard-card";
import { DashboardSkeleton, SummarySkeleton } from "./dashboard-skeleton";
import { type Kpi, KpiStrip } from "./kpi-strip";
import { NextStepsCard } from "./next-steps-card";
import { TASK_LIMIT, TaskList } from "./task-list";

const ACTIVE_DEALS = "Deal Aktif";
const RUNNING_POC = "POC Berjalan";

const POC_STATE: Record<DashboardPoc["state"], string> = {
  overdue: "Lewat Tenggat",
  long: "Terlalu Lama",
  unresolved: "Belum Ada Hasil",
  running: "Berjalan",
};

const days = (value: number) =>
  `${value.toLocaleString("id-ID", { maximumFractionDigits: 1 })} hari`;
const points = (value: number) => `${Math.round(value * 100)} poin`;

type View = { data: TechnicalReport; scope: DashboardScope };

export function technicalAttention(
  data: TechnicalReport,
  scope: DashboardScope,
): AttentionItem[] {
  return [
    {
      label: "Tinjau POC",
      urgency: "warning",
      count: data.kpi.poc_attention,
      detail: "Lewat tenggat, berjalan terlalu lama, atau belum ada hasil",
      icon: FlaskConical,
      link: { to: "/funnel", search: dealSearch(scope, { focus: "poc" }) },
    },
    {
      label: "Perbarui deal",
      count: data.kpi.needs_update,
      detail: "Melewati batas waktu pembaruan",
      icon: Clock,
      link: {
        to: "/funnel",
        search: dealSearch(scope, { status: "needs_update" }),
      },
    },
    {
      label: "Tinjau sertifikat",
      count: data.kpi.certs_expiring,
      detail: "Masa berlaku berakhir dalam 90 hari",
      icon: Award,
      link: {
        to: "/certifications",
        search: {
          expiry: "expiring",
          ...(scope.owner ? { tps: scope.owner } : {}),
        },
      },
    },
  ];
}

export function TechnicalDashboard({ role, scope }: DivisionDashboardProps) {
  const query = useQuery(technicalQueryOptions(scope));
  if (role === "staff" && !query.isError) {
    return (
      <StaffDashboard
        scope={scope}
        data={query.isPlaceholderData ? undefined : query.data}
        updating={query.isFetching}
      />
    );
  }
  if (query.isPending || query.isPlaceholderData) return <DashboardSkeleton />;
  if (query.isError) {
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  }
  const view = { data: query.data, scope };
  const { kpi } = query.data;
  return (
    <div
      className="dashboard-groups flex flex-col gap-4 @min-[900px]/dashboard:gap-6"
      aria-busy={query.isFetching}
    >
      <KpiStrip
        scope={scope}
        label="Angka Utama TPS"
        items={role === "manager" ? managerKpis(view) : workKpis(view)}
        progress={
          role === "manager"
            ? ratio(kpi.poc_success, kpi.poc_success + kpi.poc_failed)
            : null
        }
      >
        <StageChart {...view} by={role === "manager" ? "days" : "count"} />
      </KpiStrip>
      {role === "spv" ? <SpvCards {...view} /> : <ManagerCards {...view} />}
    </div>
  );
}

function pocRunning({ data, scope }: View): Kpi {
  return {
    label: RUNNING_POC,
    value: formatNumber(data.kpi.poc_running),
    detail: `${formatNumber(data.kpi.poc_attention)} POC perlu ditinjau.`,
    link: {
      to: "/funnel",
      search: dealSearch(scope, { stage: "poc", status: "open" }),
    },
  };
}

export function winRateKpi({ data: { kpi }, scope }: View): Kpi {
  const current = ratio(kpi.won, kpi.won + kpi.lost);
  return {
    label: REPORT_LABELS.win_rate,
    value: percentText(current),
    detail:
      current === null
        ? "Belum ada deal yang ditutup."
        : `${formatNumber(kpi.won)} dari ${formatNumber(kpi.won + kpi.lost)} deal dimenangkan.`,
    comparison: compare(
      current,
      ratio(kpi.won_previous, kpi.won_previous + kpi.lost_previous),
      points,
    ),
    link: {
      to: "/funnel",
      search: dealSearch(scope, {
        funnel_status: "won",
        closed_quarter: quarterKey(scope),
      }),
    },
  };
}

function PocBreakdown({ kpi }: { kpi: TechnicalReport["kpi"] }) {
  return (
    <dl className="space-y-2">
      {(
        [
          ["Berhasil", kpi.poc_success],
          ["Gagal", kpi.poc_failed],
          ["Total Selesai", kpi.poc_success + kpi.poc_failed],
        ] as const
      ).map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4">
          <dt>{label}</dt>
          <dd className="font-semibold">{formatNumber(value)}</dd>
        </div>
      ))}
    </dl>
  );
}
export function pocSuccessKpi(
  { kpi }: TechnicalReport,
  scope: DashboardScope,
): Kpi {
  const finished = kpi.poc_success + kpi.poc_failed;
  return {
    label: "Keberhasilan POC",
    link: {
      to: "/funnel",
      search: dealSearch(scope, { poc_quarter: quarterKey(scope) }),
    },
    breakdown: <PocBreakdown kpi={kpi} />,
    value: percentText(ratio(kpi.poc_success, finished)),
    detail:
      finished === 0
        ? "Belum ada POC yang selesai."
        : `${formatNumber(kpi.poc_success)} dari ${formatNumber(finished)} POC berhasil.`,
    comparison: compare(
      ratio(kpi.poc_success, finished),
      ratio(
        kpi.poc_success_previous,
        kpi.poc_success_previous + kpi.poc_failed_previous,
      ),
      points,
    ),
  };
}

function certsKpi({ data, scope }: View): Kpi {
  const { valid, expiring } = data.certifications;
  return {
    label: "Sertifikat Berlaku",
    value: formatNumber(valid + expiring),
    detail: `${formatNumber(expiring)} sertifikat berakhir dalam 90 hari.`,
    link: {
      to: "/certifications",
      search: scope.owner ? { tps: scope.owner } : {},
    },
  };
}

function workKpis(view: View): Kpi[] {
  const { kpi } = view.data;
  return [
    pocRunning(view),
    {
      label: ACTIVE_DEALS,
      value: formatNumber(kpi.open),
      detail: `${formatNumber(kpi.needs_update)} deal perlu diperbarui.`,
      link: {
        to: "/funnel",
        search: dealSearch(view.scope, { status: "open" }),
      },
    },
    {
      label: "Aktivitas",
      value: formatNumber(kpi.activities),
      comparison: compare(
        kpi.activities,
        kpi.activities_previous,
        formatNumber,
      ),
      link: { to: "/activities", search: activityPeriod(view.scope) },
    },
    winRateKpi(view),
    certsKpi(view),
  ];
}

function managerKpis(view: View): Kpi[] {
  const { kpi } = view.data;
  return [
    pocSuccessKpi(view.data, view.scope),
    {
      label: "Lama POC",
      link: {
        to: "/funnel",
        search: dealSearch(view.scope, { poc_quarter: quarterKey(view.scope) }),
      },
      breakdown: (
        <>
          <PocBreakdown kpi={kpi} />
          <p>
            Rata-rata {quarterLabel(view.scope)}:{" "}
            {kpi.poc_days === null ? "belum tersedia" : days(kpi.poc_days)}
          </p>
          <p>
            Kuartal sebelumnya:{" "}
            {kpi.poc_days_previous === null
              ? "belum tersedia"
              : days(kpi.poc_days_previous)}
          </p>
        </>
      ),
      value: kpi.poc_days === null ? "–" : days(kpi.poc_days),
      detail: "Rata-rata durasi POC yang sudah selesai",
      comparison: compare(kpi.poc_days, kpi.poc_days_previous, days, "down"),
    },
    pocRunning(view),
    winRateKpi(view),
    certsKpi(view),
  ];
}

export function PocCard({ data, scope }: View) {
  return (
    <DashboardCard
      title="Daftar POC"
      info="POC yang perlu ditinjau tampil lebih dulu. Durasi dihitung sejak POC dimulai."
      empty={data.pocs.length === 0 && "Belum ada POC yang dapat ditampilkan."}
      footer={
        <Link
          to="/funnel"
          search={dealSearch(scope, { stage: "poc", status: "open" })}
          className={CARD_LINK}
        >
          Lihat POC aktif di Funnel
        </Link>
      }
    >
      <ul className="flex flex-col gap-1">
        {data.pocs.map((poc) => (
          <li key={poc.id}>
            <Link
              to="/funnel"
              search={dealSearch(scope, { project: poc.id })}
              className="flex items-center gap-3 rounded-xl px-2 py-2 outline-none transition-colors hover:bg-raised focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <span className="min-w-0 flex-1">
                <span className="block line-clamp-2 break-words font-medium text-sm">
                  {poc.customer}
                </span>
                <span className="block truncate text-muted-foreground text-xs">
                  <ProductNames names={poc.products} />{" "}
                  {[
                    poc.owner,
                    poc.end ? `tanggal selesai ${formatTanggal(poc.end)}` : "",
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </span>
              </span>
              <Badge
                variant="outline"
                className={cn(
                  poc.state === "running" &&
                    "border-activity/30 bg-activity/8 text-activity",
                  poc.state === "overdue" &&
                    "border-destructive/30 bg-destructive/8 text-destructive",
                  (poc.state === "long" || poc.state === "unresolved") &&
                    "border-warning/30 bg-warning/8 text-warning",
                )}
              >
                {POC_STATE[poc.state]}
              </Badge>
              <span className="w-16 shrink-0 text-right text-sm tabular-nums">
                {days(poc.days)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </DashboardCard>
  );
}

function ExpiringCerts({ data, scope }: View) {
  const items = data.certifications.expiring_items;
  return (
    <DashboardCard
      title="Sertifikat Segera Berakhir"
      subtitle="Dalam 90 hari ke depan"
      empty={items.length === 0 && "Tidak ada sertifikat yang segera berakhir."}
      footer={
        <Link
          to="/certifications"
          search={{ expiry: "expiring", tps: scope.owner }}
          className={CARD_LINK}
        >
          {items.length
            ? "Lihat semua sertifikat yang segera berakhir"
            : "Periksa di Sertifikasi"}
        </Link>
      }
    >
      <ul className="flex flex-col gap-1">
        {items.slice(0, 6).map((cert) => (
          <li key={cert.id}>
            <Link
              to="/certifications"
              search={{ certificate: cert.id }}
              className="flex items-center justify-between gap-3 rounded-lg p-2 hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="min-w-0">
                <span className="block line-clamp-2 break-words font-medium text-sm">
                  {cert.name}
                </span>
                <span className="block truncate text-muted-foreground text-xs">
                  {[cert.person, cert.issuer].filter(Boolean).join(", ")}
                </span>
              </span>
              <span className="shrink-0 text-sm tabular-nums">
                {formatTanggal(cert.expiry)}
              </span>
              <ArrowUpRight
                aria-hidden="true"
                className="size-4 shrink-0 text-primary"
              />
            </Link>
          </li>
        ))}
      </ul>
    </DashboardCard>
  );
}

function StageChart({ data, scope, by }: View & { by: "count" | "days" }) {
  const navigate = useNavigate();
  const title = by === "count" ? "Deal Aktif per Stage" : "Waktu per Stage";
  const rows = data.stages.filter((stage) =>
    by === "count" ? stage.count > 0 : stage.avg_days !== null,
  );
  return (
    <>
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {by === "count"
            ? "Jumlah deal yang masih aktif saat ini"
            : "Rata-rata waktu hingga berpindah stage dalam 12 bulan terakhir"}
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="my-auto text-sm text-muted-foreground">
          {by === "count"
            ? "Belum ada deal aktif."
            : "Belum ada deal yang berpindah stage."}
        </p>
      ) : (
        <BarList
          compact
          highlight="poc"
          className="flex-1 justify-evenly"
          label={title}
          onSelect={(stage) =>
            void navigate({
              to: "/funnel",
              search: dealSearch(scope, { stage, status: "open" }),
            })
          }
          items={rows.map((stage) => ({
            key: stage.stage,
            label: stageOf(stage.stage).label,
            note:
              by === "count"
                ? stage.avg_days === null
                  ? undefined
                  : `rata-rata ${days(stage.avg_days)}`
                : undefined,
            value: by === "count" ? stage.count : (stage.avg_days ?? 0),
            text:
              by === "count"
                ? `${stage.count} deal`
                : days(stage.avg_days ?? 0),
          }))}
        />
      )}
    </>
  );
}

function ActivityCard({ data, scope }: View) {
  const types = useQuery({
    ...activityTypesQueryOptions,
    enabled: data.activity_types.length > 0,
  });
  const search = activityPeriod(scope);
  function activityRow(name: string): BarItem["renderRow"] {
    const matches = types.data?.filter((type) => type.name === name);
    if (matches?.length !== 1 || !matches[0]) return undefined;
    const type = matches[0].id;
    return (content, className) => (
      <Link to="/activities" search={{ ...search, type }} className={className}>
        {content}
      </Link>
    );
  }

  return (
    <DashboardCard
      title="Aktivitas per Jenis"
      subtitle={quarterLabel(scope)}
      empty={
        data.activity_types.length === 0 &&
        "Belum ada aktivitas di kuartal ini."
      }
      footer={
        <Link to="/activities" search={search} className={CARD_LINK}>
          Lihat semua aktivitas
        </Link>
      }
    >
      <BarList
        label="Aktivitas per Jenis"
        items={data.activity_types.slice(0, 6).map(({ name, count }) => ({
          key: name,
          label: activityLabel(name),
          renderRow: activityRow(name),
          value: count,
          text: formatNumber(count),
        }))}
      />
    </DashboardCard>
  );
}

// Staff metrics and monthly tasks load independently. Keep each slot mounted
// so that a late task response cannot replace the entire dashboard.
function StaffDashboard({
  scope,
  data,
  updating,
}: {
  scope: DashboardScope;
  data?: TechnicalReport;
  updating: boolean;
}) {
  const { teamIds, me } = useReportTeams("tps");
  const report = useQuery(
    reportQueryOptions(currentMonth(), scope.owner, teamIds),
  );
  const view = data && { scope, data };
  const tasks = report.data
    ? buildTasks({ ...report.data.attention, poc_too_long: [] })
    : [];
  return (
    <div
      className="dashboard-groups flex flex-col gap-4 @min-[900px]/dashboard:gap-6"
      aria-busy={Boolean(data) && (updating || report.isLoading)}
    >
      {view ? (
        <KpiStrip scope={scope} label="Angka Utama TPS" items={workKpis(view)}>
          <StageChart {...view} by="count" />
        </KpiStrip>
      ) : (
        <>
          <span className="sr-only" role="status">
            Memuat ringkasan TPS…
          </span>
          <SummarySkeleton />
        </>
      )}
      <NextStepsCard scope={scope} />
      <div
        className={
          view && report.data
            ? dashboardPair(
                Math.min(tasks.length, TASK_LIMIT),
                view.data.pocs.length,
              )
            : dashboardPair()
        }
      >
        {report.data ? (
          <TaskList
            division={scope.division}
            owner={scope.owner}
            title="Tugas Bulan Ini"
            tasks={tasks}
          />
        ) : me.isError && !me.data ? (
          <QueryError error={me.error} onRetry={() => void me.refetch()} />
        ) : me.data && teamIds?.length === 0 ? (
          <DashboardCard title="Tugas Bulan Ini">
            <p className="text-sm text-muted-foreground">
              Pilih tim lain untuk melihat tugas.
            </p>
          </DashboardCard>
        ) : report.isError ? (
          <QueryError
            error={report.error}
            onRetry={() => void report.refetch()}
          />
        ) : (
          <DashboardCard title="Tugas Bulan Ini" subtitle="Memuat tugas…">
            <div className="grid gap-1.5 content-start" aria-hidden>
              {["a", "b", "c", "d", "e", "f"].map((key) => (
                <Skeleton className="h-14" key={key} />
              ))}
            </div>
          </DashboardCard>
        )}
        {view ? (
          <PocCard {...view} />
        ) : (
          <DashboardCard title="Daftar POC">
            <Skeleton className="h-64" />
          </DashboardCard>
        )}
      </div>
      {view && (
        <div
          className={dashboardPair(
            Math.min(view.data.activity_types.length, 6),
            Math.min(view.data.certifications.expiring_items.length, 6),
          )}
        >
          <ActivityCard {...view} />
          <ExpiringCerts {...view} />
        </div>
      )}
    </div>
  );
}

function Workload({ data, scope }: View) {
  const number = "text-right tabular-nums";
  return (
    <DashboardCard
      title="Beban Kerja per Orang"
      info="Deal aktif dan POC berjalan saat ini, serta aktivitas pada kuartal yang dipilih"
      empty={
        data.people.length === 0 &&
        "Belum ada pekerjaan yang tercatat untuk anggota tim."
      }
    >
      <div className="relative overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nama</TableHead>
              <TableHead className={number}>{ACTIVE_DEALS}</TableHead>
              <TableHead className={number}>{RUNNING_POC}</TableHead>
              <TableHead className={number}>Deal Perlu Diperbarui</TableHead>
              <TableHead className={number}>Aktivitas</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.people.map((row) => (
              <TableRow
                key={row.personnel.id}
                className="relative hover:bg-control-hover focus-within:bg-control-hover"
              >
                <TableCell>
                  <Link
                    to="/funnel"
                    search={dealSearch(scope, {
                      tps: row.personnel.id,
                      status: "open",
                    })}
                    className="font-medium after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
                  >
                    {row.personnel.full_name}
                  </Link>
                </TableCell>
                <TableCell className={number}>{row.open}</TableCell>
                <TableCell className={number}>{row.poc_running}</TableCell>
                <TableCell
                  className={cn(number, row.needs_update > 0 && "text-warning")}
                >
                  {row.needs_update}
                </TableCell>
                <TableCell className={number}>{row.activities}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </DashboardCard>
  );
}

function SpvCards(view: View) {
  return (
    <>
      <Workload {...view} />
      <ActivityCard {...view} />
      <NextStepsCard
        scope={view.scope}
        items={technicalAttention(view.data, view.scope)}
      />
      <div
        className={dashboardPair(
          view.data.pocs.length,
          Math.min(view.data.certifications.expiring_items.length, 6),
        )}
      >
        <PocCard {...view} />
        <ExpiringCerts {...view} />
      </div>
    </>
  );
}

function CertificationCoverage({ data, scope }: View) {
  const { brands } = data.certifications;
  return (
    <DashboardCard
      title="Sertifikasi per Brand"
      info="Jumlah pemegang sertifikat yang masih berlaku dan jumlah deal aktif"
      empty={brands.length === 0 && "Belum ada data sertifikasi per brand."}
    >
      <BarList
        compact
        highlight={brands[0]?.name}
        label="Orang Bersertifikat per Brand"
        items={brands.slice(0, 8).map((brand) => ({
          key: brand.name,
          label: brand.name,
          icon: <ProductLogo name={brand.name} />,
          renderRow: (content: React.ReactNode, className: string) => (
            <Link
              to="/certifications"
              search={{
                q: brand.name,
                tps: scope.owner,
                kind: "certification",
                status: "pass",
              }}
              className={className}
            >
              {content}
            </Link>
          ),
          note: `${formatNumber(brand.open)} deal aktif`,
          value: brand.holders,
          text: brand.holders === 0 ? "Belum ada" : `${brand.holders} orang`,
        }))}
      />
    </DashboardCard>
  );
}

function ManagerCards(view: View) {
  const { poc_success, poc_failed, poc_running } = view.data.kpi;
  const statuses = [
    { key: "success", label: "Berhasil", value: poc_success },
    { key: "failed", label: "Gagal", value: poc_failed },
    { key: "running", label: "Berjalan", value: poc_running },
  ];
  return (
    <>
      <div
        className={dashboardPair(
          statuses.some((row) => row.value > 0) ? statuses.length : 0,
          Math.min(view.data.certifications.brands.length, 8),
        )}
      >
        <DashboardCard
          title="Status POC"
          subtitle={quarterLabel(view.scope)}
          info="Hasil POC pada kuartal terpilih dan jumlah POC yang masih berjalan."
          empty={
            !statuses.some((row) => row.value > 0) &&
            "Belum ada POC yang selesai atau berjalan."
          }
        >
          <BarList
            compact
            highlight="success"
            label="Jumlah POC per Status"
            items={statuses.map((item) => ({
              ...item,
              renderRow: (content: React.ReactNode, className: string) =>
                item.key === "running" ? (
                  <Link
                    className={className}
                    to="/funnel"
                    search={dealSearch(view.scope, {
                      stage: "poc",
                      status: "open",
                    })}
                  >
                    {content}
                  </Link>
                ) : (
                  <Popover>
                    <PopoverTrigger className={className}>
                      {content}
                    </PopoverTrigger>
                    <DataPopover aria-label="Status POC">
                      <strong>POC Selesai {quarterLabel(view.scope)}</strong>
                      <PocBreakdown kpi={view.data.kpi} />
                    </DataPopover>
                  </Popover>
                ),
              text: formatNumber(item.value),
            }))}
          />
        </DashboardCard>
        <CertificationCoverage {...view} />
      </div>
      <NextStepsCard
        scope={view.scope}
        items={technicalAttention(view.data, view.scope)}
      />
      <div
        className={dashboardPair(
          view.data.pocs.length,
          Math.min(view.data.certifications.expiring_items.length, 6),
        )}
      >
        <PocCard {...view} />
        <ExpiringCerts {...view} />
      </div>
    </>
  );
}

function activityPeriod(scope: DashboardScope) {
  const date = (month: number, day: number) =>
    new Date(Date.UTC(scope.year, month, day)).toISOString().slice(0, 10);
  return {
    from: date((scope.quarter - 1) * 3, 1),
    to: date(scope.quarter * 3, 0),
    ...(scope.owner ? { tps: scope.owner } : {}),
  };
}
