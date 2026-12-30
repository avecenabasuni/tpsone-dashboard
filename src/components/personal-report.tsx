import { todayJakarta } from "@shared/dates";
import {
  formatNumber,
  formatRupiah,
  formatTanggal,
  formatUsd,
} from "@shared/format";
import type { ReportSummary } from "@shared/types";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Award,
  BadgeCheck,
  ChevronRight,
  ClipboardList,
  GraduationCap,
  TimerReset,
} from "lucide-react";
import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ALL_MONTHS, monthLabel, reportLoadingText } from "@/lib/report-month";
import { cn } from "@/lib/utils";
import { weekLabel } from "@/lib/week-label";
import { PersonalTrend } from "./personal-trend";
import { MetricLabel, metricTarget } from "./report-drilldown";

const personalPanel =
  "min-w-0 rounded-[18px] gap-0 px-4 py-5 @min-[840px]/dashboard:px-6 @min-[840px]/dashboard:py-6";
const title = "text-lg font-semibold leading-snug tracking-tight";
const muted = "text-muted-foreground text-xs";
const action =
  "inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline";
const heading = "flex flex-wrap items-center justify-between gap-x-3 gap-y-1";
const row =
  "flex w-full items-center gap-3 py-4 text-left text-sm hover:text-primary control-focus";
const arrow = (
  <ChevronRight className="size-4 shrink-0 text-primary" aria-hidden />
);

function Summary({
  report,
  loadingMonth,
}: {
  report: ReportSummary;
  loadingMonth?: string;
}) {
  const { kpi, kpi_delta: delta, previous_month: previous } = report;
  const metrics = ["projects_handled", "poc", "close_won", "win_rate"] as const;
  return (
    <Card
      id="ringkasan"
      role="region"
      aria-label="KPI Laporan"
      className={cn(
        personalPanel,
        "scroll-mt-24 bg-linear-to-br from-card via-card to-primary/8",
      )}
    >
      <div className={heading}>
        <h2 className={title}>Ringkasan Kinerja</h2>
        {loadingMonth ? (
          <p role="status" className={cn(muted, "max-sm:w-full")}>
            {reportLoadingText(report.month, loadingMonth)}
          </p>
        ) : (
          previous &&
          delta && (
            <p className={cn(muted, "max-sm:w-full")}>
              Dibanding {monthLabel(previous)}
            </p>
          )
        )}
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-x-3 gap-y-6 pb-3 sm:mt-6 sm:pb-0 @min-[840px]/dashboard:grid-cols-4 @min-[840px]/dashboard:gap-x-8">
        {metrics.map((key) => {
          const rate = key === "win_rate";
          const value = kpi[key];
          const change = delta?.[key];
          const context = rate
            ? value === null
              ? "Belum ada deal yang ditutup"
              : `${formatNumber(kpi.close_won)} dari ${formatNumber(kpi.close_won + kpi.close_lost)} deal dimenangkan`
            : previous && change != null && value !== null
              ? `${formatNumber(value - change)} pada ${monthLabel(previous).split(" ")[0]}`
              : null;
          return (
            <div key={key} className={cn(metricTarget, "min-w-0 py-1.5")}>
              <dt className="font-medium text-muted-foreground text-xs sm:text-sm">
                <MetricLabel metric={key} report={report} />
              </dt>
              <dd className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 sm:gap-x-5">
                <strong
                  data-slot="report-number"
                  key={value}
                  className="metric-value text-[30px] leading-tight tracking-tight tabular-nums sm:text-4xl"
                >
                  {value === null
                    ? "–"
                    : rate
                      ? `${(100 * value).toLocaleString("id-ID", {
                          maximumFractionDigits: 1,
                        })}%`
                      : formatNumber(value)}
                </strong>
                {change != null && (
                  <span
                    className={cn(
                      "min-w-11 rounded-lg px-2 py-1 text-center font-semibold text-xs tabular-nums",
                      (rate || key === "close_won") && change !== 0
                        ? change > 0
                          ? "bg-positive/10 text-positive"
                          : "bg-negative/10 text-negative"
                        : "bg-primary/8 text-primary",
                    )}
                  >
                    {(rate ? 100 * change : change).toLocaleString("id-ID", {
                      signDisplay: "exceptZero",
                      maximumFractionDigits: 1,
                    })}
                    {rate ? " poin" : ""}
                  </span>
                )}
              </dd>
              {context && (
                <dd className={cn(muted, "mt-1 max-sm:sr-only")}>{context}</dd>
              )}
            </div>
          );
        })}
      </dl>
    </Card>
  );
}

function Detail({
  label,
  children,
  trigger,
  className,
  open,
  onOpenChange,
}: {
  label: string;
  children: ReactNode;
  trigger: ReactNode;
  className: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <button type="button" className={className}>
          {trigger}
        </button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="@container/dashboard sm:max-w-4xl grid-cols-1"
      >
        <DialogTitle className="pr-7">{label}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function Priorities({
  attention,
  children,
  queue,
  onQueueChange,
}: {
  attention: ReportSummary["attention"];
  children: ReactNode;
  queue?: string;
  onQueueChange: (queue?: "stale" | "poc" | "certs") => void;
}) {
  const { poc_too_long: pocs, stale, expiring_certs: certs } = attention;
  const total = pocs.length + stale.length + certs.length;
  const today = todayJakarta();
  const date = new Date(`${today}T12:00:00Z`).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  });
  const items = [];
  for (let i = 0; i < 3 && items.length < 3; i++) {
    const poc = pocs[i],
      project = stale[i],
      cert = certs[i];
    if (poc)
      items.push({
        id: poc.id,
        kind: "poc",
        name: poc.customer_name,
        description: `Durasi POC melewati batas waktu (${poc.days} hari)`,
        label: "Tinjau POC",
        icon: TimerReset,
        color: "text-warning",
        background: "bg-warning/8",
      });
    if (project)
      items.push({
        id: project.id,
        kind: "stale",
        name: project.customer_name,
        description: `Terakhir diperbarui ${project.days} hari yang lalu`,
        label: "Buka project",
        icon: ClipboardList,
        color: "text-primary",
        background: "bg-primary/10",
      });
    if (cert)
      items.push({
        id: cert.id,
        kind: "cert",
        name: cert.name,
        description: `Sertifikat berakhir ${formatTanggal(cert.expiry)}`,
        label: "Buka Sertifikasi",
        icon: Award,
        color: "text-activity",
        background: "bg-activity/8",
      });
  }
  return (
    <Card id="tindakan" className={cn(personalPanel, "scroll-mt-24")}>
      <div className={heading}>
        <h2 className={title}>Prioritas Hari Ini</h2>
        <p className={muted}>{date}</p>
      </div>
      {!total && (
        <p className={cn(muted, "mt-5")}>
          Tidak ada project, POC, atau sertifikat yang perlu ditinjau.
        </p>
      )}
      <ul className="mt-2 divide-y">
        {items
          .slice(0, 3)
          .map(
            ({
              id,
              kind,
              name,
              description,
              label,
              icon: Icon,
              color,
              background,
            }) => {
              const content = (
                <>
                  <span
                    className={cn(
                      "grid size-10 shrink-0 place-items-center rounded-xl",
                      color,
                      background,
                    )}
                  >
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <strong className="block text-base font-semibold">
                      {name}
                    </strong>
                    <span className={muted}>{description}</span>
                  </span>
                  <span className={cn("font-semibold max-xl:sr-only", color)}>
                    {label}
                  </span>
                  {arrow}
                </>
              );
              const classes = cn(row, "min-h-[72px]");
              return (
                <li key={kind + id}>
                  {kind === "cert" ? (
                    <Link
                      className={classes}
                      to="/certifications"
                      search={{ certificate: id }}
                    >
                      {content}
                    </Link>
                  ) : (
                    <Link
                      className={classes}
                      to="/funnel"
                      search={{ project: id }}
                    >
                      {content}
                    </Link>
                  )}
                </li>
              );
            },
          )}
      </ul>
      {(total > 3 || queue) && (
        <Detail
          label="Semua Prioritas"
          open={Boolean(queue)}
          onOpenChange={(isOpen) => {
            onQueueChange(
              isOpen
                ? pocs.length
                  ? "poc"
                  : stale.length
                    ? "stale"
                    : "certs"
                : undefined,
            );
          }}
          className={cn(action, "self-start min-h-9")}
          trigger={
            <>
              Lihat semua ({total}) <ArrowRight className="size-4" />
            </>
          }
        >
          {children}
        </Detail>
      )}
    </Card>
  );
}

function Weekly({
  tps,
  report,
  children,
}: {
  tps: string;
  report: ReportSummary;
  children: ReactNode;
}) {
  const {
    productivity: { weeks, series },
    month,
  } = report;
  const all = month === ALL_MONTHS;
  const counts = weeks.map((_, index) =>
    series.reduce((sum, item) => sum + (item.counts[index] ?? 0), 0),
  );
  const max = Math.max(...counts, 1);
  const total = counts.reduce((sum, n) => sum + n, 0);
  return (
    <Card id="produktivitas" className={cn(personalPanel, "scroll-mt-24")}>
      <div className={heading}>
        <h2 className={title}>Aktivitas Mingguan</h2>
        <Link
          className={action}
          to="/activities"
          search={{ tps, from: weeks[0]?.start, to: weeks.at(-1)?.end }}
        >
          Buka Aktivitas <ArrowRight aria-hidden className="size-5" />
        </Link>
      </div>
      <p className={cn(muted, "mt-1")}>
        {formatNumber(total)} aktivitas{" "}
        {all
          ? `dalam ${weeks.length} minggu terakhir`
          : `pada ${monthLabel(month)}`}
      </p>
      <div className="min-w-0 pb-1">
        <Detail
          label="Aktivitas Mingguan"
          className="relative flex w-full pt-10 control-focus"
          trigger={
            <>
              <span className="sr-only">Lihat tabel aktivitas mingguan</span>
              {weeks.map((week, i) => {
                const count = counts[i] ?? 0;
                const from = Number(week.start.slice(-2)),
                  to = Number(week.end.slice(-2));
                return (
                  <span
                    key={week.start}
                    aria-hidden
                    className="flex min-w-0 flex-1 flex-col items-center text-center text-xs"
                  >
                    <span className="flex h-28 w-full items-end justify-center border-b sm:h-36">
                      <span
                        className="data-segment relative w-[48%] max-w-12"
                        style={{ height: `${(count / max) * 100}%` }}
                      >
                        <span className="data-column absolute inset-0 rounded-t-[5px] bg-brand-gradient" />
                        <span className="absolute -top-6 left-1/2 -translate-x-1/2 font-semibold tabular-nums text-primary">
                          {formatNumber(count)}
                        </span>
                      </span>
                    </span>
                    <span className="mt-2 w-full px-0.5 leading-4 text-muted-foreground [overflow-wrap:anywhere]">
                      {all
                        ? weekLabel(week)
                        : from === to
                          ? from
                          : `${from}–${to}`}
                    </span>
                  </span>
                );
              })}
            </>
          }
        >
          {children}
        </Detail>
      </div>
    </Card>
  );
}

export function PersonalReport({
  onMonthChange,
  loadingMonth,
  report,
  tps,
  attention,
  funnel,
  breakdown,
  comparison,
  productivity,
  certificates,
  queue,
  onQueueChange,
}: {
  report: ReportSummary;
  tps: string;
  loadingMonth?: string;
  onMonthChange: (month: string) => void;
  attention: ReactNode;
  funnel: ReactNode;
  breakdown: ReactNode;
  comparison: ReactNode;
  productivity: ReactNode;
  certificates: ReactNode;
  queue?: string;
  onQueueChange: (queue?: "stale" | "poc" | "certs") => void;
}) {
  const {
    kpi,
    month,
    cert_recap: { total },
  } = report;
  const period = monthLabel(month);
  const { stale, poc_too_long, expiring_certs } = report.attention;
  const priorities = stale.length + poc_too_long.length + expiring_certs.length;
  return (
    <>
      <Summary report={report} loadingMonth={loadingMonth} />
      <div className="grid min-w-0 gap-4 @min-[900px]/dashboard:gap-6 @min-[840px]/dashboard:grid-cols-2">
        <div
          className={cn(
            "grid min-w-0 grid-cols-1 gap-4 @min-[840px]/dashboard:col-span-2 @min-[900px]/dashboard:gap-6",
            report.trend?.length && priorities >= 2
              ? "@min-[840px]/dashboard:grid-cols-2"
              : undefined,
          )}
        >
          <Priorities
            attention={report.attention}
            queue={queue}
            onQueueChange={onQueueChange}
          >
            {attention}
          </Priorities>
          <PersonalTrend
            trend={report.trend}
            month={report.month}
            onMonthChange={onMonthChange}
          />
        </div>
        <Card className={personalPanel}>
          <div className={heading}>
            <h2 className={title}>Pipeline Saya</h2>
            <Link
              className={action}
              to="/funnel"
              search={{ report_filter: month + ":pipeline_count", tps }}
            >
              Buka Funnel <ArrowRight className="size-5" />
            </Link>
          </div>
          <p className="mt-5 text-[22px] sm:text-[28px] font-bold tracking-tight leading-tight">
            {formatNumber(kpi.pipeline_count)} dari{" "}
            {formatNumber(kpi.projects_handled)} project masih aktif
          </p>
          <p className={cn(muted, "mt-2")}>
            Project yang ditangani{" "}
            {month === ALL_MONTHS ? "selama semua periode" : `pada ${period}`}
          </p>
          <p className="mt-5 text-sm text-muted-foreground font-medium">
            Nilai Pipeline Aktif
          </p>
          <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 font-semibold text-[22px] tracking-tight [overflow-wrap:anywhere]">
            <span className="min-w-2/5 max-w-full">
              {formatRupiah(kpi.pipeline_value_idr)}
            </span>
            <span>{formatUsd(kpi.pipeline_value_usd)}</span>
          </div>
          <p className={cn(muted, "mt-2")}>
            Per {formatTanggal(todayJakarta())}
          </p>
        </Card>
        <Weekly report={report} tps={tps}>
          {productivity}
        </Weekly>
        <Card id="sertifikasi" className={cn(personalPanel, "scroll-mt-24")}>
          <div className={heading}>
            <h2 className={title}>Pelatihan dan Sertifikasi</h2>
            <Link to="/certifications" search={{ tps }} className={action}>
              Buka Sertifikasi <ArrowRight className="size-5" />
            </Link>
          </div>
          <p className={cn(muted, "mt-1 mb-2")}>{period}</p>
          <div className="divide-y">
            <Detail
              label="Pelatihan"
              className={cn(row, "min-h-20")}
              trigger={
                <>
                  <span className="grid place-items-center size-10 shrink-0 rounded-xl bg-primary/10 text-primary">
                    <GraduationCap className="size-5" />
                  </span>
                  <span className="flex-1">
                    <strong className="block font-semibold text-base">
                      {total.training_done
                        ? `Menyelesaikan ${total.training_done} pelatihan`
                        : "Belum ada pelatihan yang selesai."}
                    </strong>
                    <span className={muted}>
                      {total.training_planned} pelatihan direncanakan
                    </span>
                  </span>
                  {arrow}
                </>
              }
            >
              {certificates}
            </Detail>
            <Detail
              label="Sertifikasi"
              className={cn(row, "min-h-20")}
              trigger={
                <>
                  <span className="grid place-items-center size-10 shrink-0 rounded-xl bg-positive/10 text-positive">
                    <BadgeCheck className="size-5" />
                  </span>
                  <span className="flex-1">
                    <strong className="block font-semibold text-base">
                      {total.certification_passed
                        ? `Lulus ${total.certification_passed} ujian sertifikasi`
                        : "Belum ada ujian sertifikasi yang dinyatakan lulus."}
                    </strong>
                    <span className={muted}>
                      {total.certification_planned} ujian direncanakan
                    </span>
                  </span>
                  {arrow}
                </>
              }
            >
              {certificates}
            </Detail>
          </div>
        </Card>
        <Card id="rincian" className={cn(personalPanel, "scroll-mt-24")}>
          <h2 className={cn(title, "mb-4")}>Rincian Laporan</h2>
          {[
            { label: "Tahap Project", content: funnel, id: "funnel" },
            {
              label:
                report.breakdown.rows.length > 1
                  ? "Project per Tim"
                  : "Rincian Project",
              content: breakdown,
              id: "project",
            },
            { label: "Perbandingan Tim", content: comparison, id: "tim" },
          ].map(
            ({ label, content, id }) =>
              content && (
                <div
                  key={id}
                  id={id}
                  className="flex items-center gap-2 border-t"
                >
                  <Detail
                    label={label}
                    className={cn(
                      row,
                      "justify-between text-base font-medium sm:min-h-[60px]",
                    )}
                    trigger={
                      <>
                        {label}
                        {arrow}
                      </>
                    }
                  >
                    {content}
                  </Detail>
                  {id === "tim" ? (
                    <Link
                      to="/team"
                      className={action}
                      aria-label="Buka Struktur Tim"
                    >
                      <ArrowRight aria-hidden className="size-5" />
                    </Link>
                  ) : (
                    <Link
                      to="/funnel"
                      search={{
                        tps,
                        report_filter: month + ":projects_handled",
                      }}
                      className={action}
                      aria-label={`Buka Funnel untuk ${label}`}
                    >
                      <ArrowRight aria-hidden className="size-5" />
                    </Link>
                  )}
                </div>
              ),
          )}
        </Card>
      </div>
    </>
  );
}
