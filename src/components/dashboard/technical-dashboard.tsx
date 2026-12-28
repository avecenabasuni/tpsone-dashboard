// Dashboard TPS: sisi teknis produk. Fokusnya POC, beban kerja, aktivitas, dan
// sertifikasi; tidak ada angka uang di sini.
import { formatNumber, formatTanggal } from "@shared/format";
import { stageOf } from "@shared/stages";
import type { DashboardPoc, TechnicalReport } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowUpRight, Award, Clock, FlaskConical } from "lucide-react";
import { BarList } from "@/components/charts/bar-list";
import { QueryError } from "@/components/query-error";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { activityLabel } from "@/lib/activity-label";
import { technicalQueryOptions } from "@/lib/dashboard-data";
import { buildTasks } from "@/lib/dashboard-insights";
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
import { CARD_LINK, DashboardCard } from "./dashboard-card";
import { DashboardSkeleton } from "./dashboard-skeleton";
import { Deck } from "./deck";
import { type Kpi, KpiStrip } from "./kpi-strip";
import { NextStepsCard } from "./next-steps-card";
import { TaskList } from "./task-list";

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
      detail: "Terlambat atau belum ada hasil",
      icon: FlaskConical,
      link: { to: "/funnel", search: dealSearch(scope, { focus: "poc" }) },
    },
    {
      label: "Perbarui deal",
      count: data.kpi.needs_update,
      detail: "Terlalu lama tanpa pembaruan",
      icon: Clock,
      link: {
        to: "/funnel",
        search: dealSearch(scope, { status: "needs_update" }),
      },
    },
    {
      label: "Tinjau sertifikat",
      count: data.kpi.certs_expiring,
      detail: "Dalam 90 hari ke depan",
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
        data={query.data}
        updating={query.isPlaceholderData}
      />
    );
  }
  if (query.isPending) return <DashboardSkeleton />;
  if (query.isError) {
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  }
  const view = { data: query.data, scope };
  return (
    <div
      className="flex flex-col gap-4 @min-[900px]/dashboard:gap-6"
      aria-busy={query.isPlaceholderData}
    >
      <KpiStrip
        scope={scope}
        label="Angka Utama TPS"
        items={role === "manager" ? managerKpis(view) : workKpis(view)}
      />
      <NextStepsCard
        scope={scope}
        items={technicalAttention(query.data, scope)}
      />
      {role === "spv" ? <SpvCards {...view} /> : <ManagerCards {...view} />}
    </div>
  );
}

function pocRunning({ data, scope }: View): Kpi {
  return {
    label: "POC Berjalan",
    value: formatNumber(data.kpi.poc_running),
    detail: `${data.kpi.poc_attention} perlu perhatian`,
    link: {
      to: "/funnel",
      search: dealSearch(scope, { stage: "poc", status: "open" }),
    },
  };
}

export function winRateKpi({ data: { kpi }, scope }: View): Kpi {
  const current = ratio(kpi.won, kpi.won + kpi.lost);
  return {
    label: "Win Rate",
    value: percentText(current),
    detail:
      current === null
        ? "Belum ada deal yang ditutup"
        : `${kpi.won} won dari ${kpi.won + kpi.lost} deal selesai`,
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

export function pocSuccessKpi({ kpi }: TechnicalReport): Kpi {
  const finished = kpi.poc_success + kpi.poc_failed;
  return {
    label: "POC Berhasil",
    value: percentText(ratio(kpi.poc_success, finished)),
    detail:
      finished === 0
        ? "Belum ada POC yang selesai"
        : `${kpi.poc_success} dari ${finished} POC selesai`,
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
    detail: `${expiring} berakhir dalam 90 hari`,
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
      label: "Deal Open",
      value: formatNumber(kpi.open),
      detail: `${kpi.needs_update} perlu diperbarui`,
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
      link: { to: "/activities" },
    },
    winRateKpi(view),
    certsKpi(view),
  ];
}

function managerKpis(view: View): Kpi[] {
  const { kpi } = view.data;
  return [
    pocSuccessKpi(view.data),
    {
      label: "Lama POC",
      value: kpi.poc_days === null ? "–" : days(kpi.poc_days),
      detail: "Rata-rata POC yang selesai",
      comparison: compare(kpi.poc_days, kpi.poc_days_previous, days, "down"),
    },
    winRateKpi(view),
    pocRunning(view),
    certsKpi(view),
  ];
}

export function PocCard({ data, scope }: View) {
  return (
    <DashboardCard
      title="POC"
      subtitle="Yang perlu perhatian dulu, lalu yang paling lama berjalan"
      empty={data.pocs.length === 0 && "Tidak ada POC yang berjalan."}
      footer={
        <Link
          to="/funnel"
          search={dealSearch(scope, { stage: "poc", status: "open" })}
          className={CARD_LINK}
        >
          Lihat semua POC di Funnel
        </Link>
      }
    >
      <ul className="flex flex-col gap-1">
        {data.pocs.map((poc) => (
          <li key={poc.id}>
            <Link
              to="/funnel"
              search={{ project: poc.id }}
              className="flex items-center gap-3 rounded-xl px-2 py-2 outline-none transition-colors hover:bg-raised focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <span className="min-w-0 flex-1">
                <span className="block line-clamp-2 break-words font-medium text-sm">
                  {poc.customer}
                </span>
                <span className="block truncate text-muted-foreground text-xs">
                  {[
                    poc.products.join(", "),
                    poc.owner,
                    poc.end ? `selesai ${formatTanggal(poc.end)}` : "",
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
          Lihat semua yang segera berakhir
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
                  {cert.person}, {cert.issuer}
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

function StageCard({ data, scope, by }: View & { by: "count" | "days" }) {
  const navigate = useNavigate();
  const rows = data.stages.filter((stage) =>
    by === "count" ? stage.count > 0 : stage.avg_days !== null,
  );
  return (
    <DashboardCard
      title={by === "count" ? "Posisi Stage" : "Waktu per Stage"}
      subtitle={
        by === "count"
          ? "Deal open di tiap stage"
          : "Rata-rata hari sebelum pindah stage, 12 bulan terakhir"
      }
      empty={
        rows.length === 0 &&
        (by === "count"
          ? "Belum ada deal open."
          : "Belum ada deal yang berpindah stage.")
      }
    >
      <BarList
        label={by === "count" ? "Deal Open per Stage" : "Hari per Stage"}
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
              : `${stage.count} deal sekarang`,
          value: by === "count" ? stage.count : (stage.avg_days ?? 0),
          text:
            by === "count" ? `${stage.count} deal` : days(stage.avg_days ?? 0),
        }))}
      />
    </DashboardCard>
  );
}

function ActivityCard({ data, scope }: View) {
  return (
    <DashboardCard
      title="Aktivitas per Jenis"
      subtitle={quarterLabel(scope)}
      empty={
        data.activity_types.length === 0 &&
        "Belum ada aktivitas di kuartal ini."
      }
      footer={
        <Link to="/activities" className={CARD_LINK}>
          Semua aktivitas
        </Link>
      }
    >
      <BarList
        label="Aktivitas per Jenis"
        items={data.activity_types.slice(0, 6).map(({ name, count }) => ({
          key: name,
          label: activityLabel(name),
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
  const report = useQuery(reportQueryOptions(currentMonth(), scope.owner));
  const view = data && { scope, data };
  return (
    <div
      className="flex flex-col gap-4 @min-[900px]/dashboard:gap-6"
      aria-busy={!data || updating || report.isPending}
    >
      {view ? (
        <KpiStrip
          scope={scope}
          label="Angka Utama TPS"
          items={workKpis(view)}
        />
      ) : (
        <Deck label="Memuat angka utama TPS">
          <div className="grid grid-cols-2 gap-1 @xl/dashboard:grid-cols-3 @xl/dashboard:gap-2 @5xl/dashboard:grid-cols-5">
            <Skeleton className="h-24 @max-xs/dashboard:h-29 @xl/dashboard:h-27 @5xl/dashboard:h-33" />
            <Skeleton className="h-full" />
            <Skeleton className="h-39 @xl/dashboard:h-27 @5xl/dashboard:h-33" />
            <Skeleton className="h-full @xl/dashboard:h-33" />
            <Skeleton className="col-span-2 h-24 @xl/dashboard:col-span-1 @xl/dashboard:h-33" />
          </div>
        </Deck>
      )}
      <NextStepsCard scope={scope} />
      <div className="grid gap-4 @min-[900px]/dashboard:gap-6 @min-[900px]/dashboard:grid-cols-2">
        {report.data ? (
          <TaskList
            owner={scope.owner}
            title="Tugas Bulan Ini"
            tasks={buildTasks({ ...report.data.attention, poc_too_long: [] })}
          />
        ) : report.isError ? (
          <QueryError
            error={report.error}
            onRetry={() => void report.refetch()}
          />
        ) : (
          <DashboardCard title="Tugas Bulan Ini" subtitle="Memuat tugas…">
            <div className="grid gap-1.5 min-h-[25.5rem]" aria-hidden>
              {["a", "b", "c", "d", "e", "f"].map((key) => (
                <Skeleton className="h-14" key={key} />
              ))}
            </div>
          </DashboardCard>
        )}
        {view ? (
          <PocCard {...view} />
        ) : (
          <DashboardCard title="POC">
            <Skeleton className="h-64" />
          </DashboardCard>
        )}
      </div>
      {view && (
        <div className="grid gap-4 @min-[900px]/dashboard:gap-6 @min-[900px]/dashboard:grid-cols-3">
          <StageCard {...view} by="count" />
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
      subtitle="Deal open, POC, dan aktivitas kuartal ini"
      empty={data.people.length === 0 && "Belum ada anggota dengan pekerjaan."}
    >
      <div className="relative overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nama</TableHead>
              <TableHead className={number}>Deal Open</TableHead>
              <TableHead className={number}>POC</TableHead>
              <TableHead className={number}>Perlu Update</TableHead>
              <TableHead className={number}>Aktivitas</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.people.map((row) => (
              <TableRow key={row.personnel.id}>
                <TableCell>
                  <Link
                    to="/funnel"
                    search={dealSearch(scope, {
                      tps: row.personnel.id,
                      status: "open",
                    })}
                    className="font-medium underline-offset-4 hover:underline"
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
      <div className="grid gap-4 @min-[900px]/dashboard:gap-6 @min-[900px]/dashboard:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Workload {...view} />
        <ActivityCard {...view} />
      </div>
      <div className="grid gap-4 @min-[900px]/dashboard:gap-6 @min-[900px]/dashboard:grid-cols-2">
        <PocCard {...view} />
        <ExpiringCerts {...view} />
      </div>
    </>
  );
}

function CertificationCoverage({ data }: View) {
  const { brands } = data.certifications;
  return (
    <DashboardCard
      title="Sertifikasi per Brand"
      subtitle="Orang bersertifikat, dibandingkan deal open brand itu"
      empty={brands.length === 0 && "Belum ada sertifikat atau deal open."}
    >
      <BarList
        label="Orang Bersertifikat per Brand"
        items={brands.slice(0, 8).map((brand) => ({
          key: brand.name,
          label: brand.name,
          note: `${brand.open} deal open`,
          value: brand.holders,
          text: brand.holders === 0 ? "Belum ada" : `${brand.holders} orang`,
        }))}
      />
    </DashboardCard>
  );
}

function ManagerCards(view: View) {
  return (
    <>
      <div className="grid gap-4 @min-[900px]/dashboard:gap-6 @min-[900px]/dashboard:grid-cols-2">
        <StageCard {...view} by="days" />
        <CertificationCoverage {...view} />
      </div>
      <div className="grid gap-4 @min-[900px]/dashboard:gap-6 @min-[900px]/dashboard:grid-cols-2">
        <PocCard {...view} />
        <ExpiringCerts {...view} />
      </div>
    </>
  );
}
