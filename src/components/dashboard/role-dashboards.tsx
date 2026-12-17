import type { ReportSummary } from "@shared/types";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ActivityTrendChart } from "@/components/activity-trend-chart";
import { AnimatedNumber } from "@/components/animated-number";
import { BreakdownChart } from "@/components/breakdown-chart";
import { EmptyState } from "@/components/empty-state";
import { FunnelChart } from "@/components/funnel-chart";
import { ReportCardHeader } from "@/components/report-card-header";
import { TeamComparison } from "@/components/team-comparison";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useMultiTenant } from "@/hooks/use-multi-tenant";
import {
  buildMemberHealth,
  buildTasks,
  type DashboardRole,
  primaryInsight,
} from "@/lib/dashboard-insights";
import { Deck, DeckStat } from "./deck";
import { PipelineHeadline } from "./deck-headline";
import { DivisionPerformance } from "./division-performance";
import { InsightCard } from "./insight-card";
import { MemberHealthList } from "./member-health";
import { ScoreBar } from "./score-bar";
import { TargetsInsights } from "./targets-insights";
import { TaskList } from "./task-list";
import { TopDeals } from "./top-deals";
import { TrendChart } from "./trend-chart";

type DashboardProps = {
  report: ReportSummary;
  firstName: string;
  /** GM/Admin sedang melihat susunan role lain; data tetap sesuai hak aksesnya. */
  preview: boolean;
};

/** Sapaan deck; saat pratinjau dijelaskan bahwa angkanya milik akun sendiri. */
function greetingFor(
  firstName: string,
  preview: boolean,
  normal: string,
  previewNote: string,
): string {
  return preview
    ? `Pratinjau tampilan. ${previewNote}`
    : `Halo, ${firstName}. ${normal}`;
}

function totalActivities(report: ReportSummary): number {
  return report.productivity.series.reduce(
    (sum, series) => sum + series.counts.reduce((a, b) => a + b, 0),
    0,
  );
}

/**
 * Susunan dashboard. Setiap anak diberi `position: relative` supaya kartu
 * setelah deck dilukis di atas pendar deck (`.glow-frame`), bukan tertimpa.
 */
const DASHBOARD_STACK = "flex flex-col gap-6 *:relative";

function Num({ value }: { value: number }) {
  return <AnimatedNumber value={value} />;
}

/** Deck dua kolom: kiri angka utama (dan tren), kanan insight dan angka pendukung. */
function DeckLayout({
  label,
  greeting,
  left,
  right,
  score,
}: {
  label: string;
  greeting: string;
  left: ReactNode;
  right: ReactNode;
  score: ReactNode;
}) {
  return (
    <Deck label={label}>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:gap-10">
        <div className="flex min-w-0 flex-col gap-7">
          <p className="text-deck-muted text-sm">{greeting}</p>
          {left}
        </div>
        <div className="flex min-w-0 flex-col gap-6">{right}</div>
      </div>
      <div className="mt-8 border-deck-line border-t pt-5">{score}</div>
    </Deck>
  );
}

function FunnelCard({
  report,
  title,
}: {
  report: ReportSummary;
  title: string;
}) {
  return (
    <Card className="motion-enter min-w-0 [--enter-delay:160ms]">
      <ReportCardHeader
        title={title}
        subtitle="Project yang pernah sampai di tiap stage bulan ini"
      />
      <CardContent>
        {report.kpi.projects_handled === 0 ? (
          <EmptyState
            title="Belum ada project di periode ini"
            description="Project yang dibuat atau berpindah stage bulan ini akan muncul di sini."
            action={
              <Button asChild variant="outline" size="sm">
                <Link to="/funnel">Buka Funnel</Link>
              </Button>
            }
          />
        ) : (
          <FunnelChart
            funnel={report.funnel}
            handled={report.kpi.projects_handled}
          />
        )}
      </CardContent>
    </Card>
  );
}

/** Staff: pekerjaan pribadi. Angka utama pipeline sendiri, lalu daftar tugas. */
export function StaffDashboard({ report, firstName, preview }: DashboardProps) {
  const { kpi } = report;
  return (
    <div className={DASHBOARD_STACK}>
      <DeckLayout
        label="Ringkasan kerja saya"
        greeting={greetingFor(
          firstName,
          preview,
          "Ini posisi pipeline Anda bulan ini.",
          `Dashboard Staff selalu memakai angka pribadi, di sini angka ${firstName}.`,
        )}
        left={
          <>
            <PipelineHeadline kpi={kpi} />
            <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
              <DeckStat
                label="Projects handled"
                value={<Num value={kpi.projects_handled} />}
              />
              <DeckStat
                label="Close Won"
                value={<Num value={kpi.close_won} />}
              />
              <DeckStat label="POC" value={<Num value={kpi.poc} />} />
              <DeckStat
                label="Aktivitas"
                value={<Num value={totalActivities(report)} />}
              />
            </div>
          </>
        }
        right={<InsightCard insight={primaryInsight("staff", report)} />}
        score={<ScoreBar value={kpi.win_rate} label="Win Rate saya" />}
      />
      <TargetsInsights month={report.month} view="staff" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <TaskList tasks={buildTasks(report.attention)} />
        <FunnelCard report={report} title="Funnel saya" />
      </div>
      <Card className="motion-enter min-w-0 [--enter-delay:200ms]">
        <ReportCardHeader
          title="Aktivitas per minggu"
          subtitle="Catatan kerja Anda di periode ini"
        />
        <CardContent>
          <ActivityTrendChart productivity={report.productivity} />
        </CardContent>
      </Card>
    </div>
  );
}

/** SPV: kesehatan anggota tim langsung dan tidak langsung, siapa yang perlu dibantu. */
export function SpvDashboard({ report, firstName, preview }: DashboardProps) {
  const { kpi } = report;
  const members = buildMemberHealth(report);
  const attention = members.filter((m) => m.stale + m.pocLong > 0).length;
  return (
    <div className={DASHBOARD_STACK}>
      <DeckLayout
        label="Ringkasan tim"
        greeting={greetingFor(
          firstName,
          preview,
          "Ini kondisi tim Anda bulan ini.",
          "Susunan SPV dengan data sesuai hak akses Anda.",
        )}
        left={
          <>
            <PipelineHeadline kpi={kpi} label="Pipeline tim" />
            <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
              <DeckStat
                label="Anggota"
                value={<Num value={members.length} />}
              />
              <DeckStat
                label="Perlu perhatian"
                value={<Num value={attention} />}
                hint="anggota"
              />
              <DeckStat
                label="Close Won"
                value={<Num value={kpi.close_won} />}
              />
              <DeckStat
                label="Aktivitas tim"
                value={<Num value={totalActivities(report)} />}
              />
            </div>
          </>
        }
        right={
          <>
            <InsightCard insight={primaryInsight("spv", report)} />
            <TeamHealthStrip members={members} />
          </>
        }
        score={<ScoreBar value={kpi.win_rate} label="Win Rate tim" />}
      />
      <TargetsInsights month={report.month} view="spv" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <MemberHealthList members={members} />
        <TaskList
          tasks={buildTasks(report.attention)}
          title="Perlu tindak lanjut"
        />
      </div>
      <FunnelCard report={report} title="Funnel tim" />
    </div>
  );
}

/**
 * Satu segmen per anggota (gaya health bar): sehat atau perlu perhatian,
 * dengan ringkasan teks supaya tidak bergantung pada warna.
 */
function TeamHealthStrip({
  members,
}: {
  members: ReturnType<typeof buildMemberHealth>;
}) {
  if (members.length === 0) return null;
  const flagged = members.filter((m) => m.stale + m.pocLong > 0);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between text-deck-muted text-xs">
        <span>Kesehatan anggota</span>
        <span className="tabular-nums">
          {flagged.length} perlu perhatian · {members.length - flagged.length}{" "}
          terkini
        </span>
      </div>
      <ul className="flex gap-1">
        {members.map((member) => {
          const bad = member.stale + member.pocLong > 0;
          return (
            <li
              key={member.id}
              title={`${member.shortName}: ${bad ? `${member.stale + member.pocLong} perlu perhatian` : "terkini"}`}
              className="motion-grow-x h-2 flex-1 rounded-full"
              style={{
                background: bad ? "var(--warning)" : "var(--deck-series-1)",
              }}
            />
          );
        })}
      </ul>
    </div>
  );
}

/** Manager: tren 6 bulan, angka per KPI, dan performa per anggota. */
export function ManagerDashboard({
  report,
  firstName,
  preview,
}: DashboardProps) {
  const { kpi } = report;
  return (
    <div className={DASHBOARD_STACK}>
      <DeckLayout
        label="Ringkasan departemen"
        greeting={greetingFor(
          firstName,
          preview,
          "Ini performa departemen Anda.",
          "Susunan Manager dengan data sesuai hak akses Anda.",
        )}
        left={
          <>
            <PipelineHeadline kpi={kpi} />
            <TrendChart trend={report.trend} />
          </>
        }
        right={
          <>
            <InsightCard insight={primaryInsight("manager", report)} />
            <div className="grid grid-cols-2 gap-6">
              <DeckStat
                label="Projects handled"
                value={<Num value={kpi.projects_handled} />}
              />
              <DeckStat
                label="Close Won"
                value={<Num value={kpi.close_won} />}
              />
              <DeckStat
                label="Close Lost"
                value={<Num value={kpi.close_lost} />}
              />
              <DeckStat label="POC" value={<Num value={kpi.poc} />} />
            </div>
          </>
        }
        score={<ScoreBar value={kpi.win_rate} label="Win Rate departemen" />}
      />
      <TargetsInsights month={report.month} view="manager" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <MemberHealthList
          members={buildMemberHealth(report)}
          title="Performa anggota"
        />
        <TaskList
          tasks={buildTasks(report.attention)}
          title="Perlu tindak lanjut"
        />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <FunnelCard report={report} title="Funnel departemen" />
        <Card className="motion-enter min-w-0 [--enter-delay:200ms]">
          <ReportCardHeader
            title="Breakdown per orang"
            subtitle="Project yang ditangani per stage"
          />
          <CardContent>
            <BreakdownChart rows={report.breakdown.rows} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

/**
 * GM dan Admin: ringkasan gabungan, performa per divisi (saat tim terpilih
 * mencakup TPS dan PS), perbandingan tim, dan deal terbesar.
 */
export function ExecutiveDashboard({ report, firstName }: DashboardProps) {
  const { kpi } = report;
  const multiTenant = useMultiTenant();
  return (
    <div className={DASHBOARD_STACK}>
      <DeckLayout
        label="Ringkasan eksekutif"
        greeting={`Halo, ${firstName}. Ini gambaran seluruh tim yang dipilih.`}
        left={
          <>
            <PipelineHeadline kpi={kpi} label="Pipeline seluruh tim" />
            <TrendChart trend={report.trend} />
          </>
        }
        right={
          <>
            <InsightCard insight={primaryInsight("executive", report)} />
            <div className="grid grid-cols-2 gap-6">
              <DeckStat
                label="Projects handled"
                value={<Num value={kpi.projects_handled} />}
              />
              <DeckStat
                label="Close Won"
                value={<Num value={kpi.close_won} />}
              />
              <DeckStat label="POC" value={<Num value={kpi.poc} />} />
              <DeckStat
                label="Tim"
                value={<Num value={report.by_tenant?.length ?? 1} />}
              />
            </div>
          </>
        }
        score={<ScoreBar value={kpi.win_rate} label="Win Rate gabungan" />}
      />
      <TargetsInsights month={report.month} view="executive" />
      {report.by_division ? (
        <DivisionPerformance rows={report.by_division} month={report.month} />
      ) : null}
      {multiTenant && report.by_tenant ? (
        <TeamComparison rows={report.by_tenant} />
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <TopDeals />
        <TaskList
          tasks={buildTasks(report.attention)}
          title="Perlu tindak lanjut"
        />
      </div>
      <FunnelCard report={report} title="Funnel gabungan" />
    </div>
  );
}

export const DASHBOARDS: Record<
  DashboardRole,
  (props: DashboardProps) => ReactNode
> = {
  staff: StaffDashboard,
  spv: SpvDashboard,
  manager: ManagerDashboard,
  executive: ExecutiveDashboard,
};
