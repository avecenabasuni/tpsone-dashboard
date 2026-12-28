// Dashboard Marketing: KPI tercapai, sesuai jadwal, dan tertinggal, target
// kuartal ini, serta progres per PIC. Angkanya dari Hoshin Plan Marketing.
import { todayJakarta } from "@shared/dates";
import { MONTH_LABELS, monthsDone } from "@shared/hoshin";
import {
  countStatuses,
  flattenKpis,
  formatKpi,
  KPI_STATUS_LABELS,
  type KpiNode,
  type KpiRow,
  type KpiStatus,
  kpiPeople,
  kpiTree,
  picName,
  quarterKpis,
  unreportedMonths,
} from "@shared/kpi";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ClipboardList, SearchCheck, TriangleAlert } from "lucide-react";
import { BarList } from "@/components/charts/bar-list";
import { DonutChart } from "@/components/charts/donut-chart";
import { EmptyState } from "@/components/empty-state";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import type { DashboardRole } from "@/lib/dashboard-insights";
import { type DashboardScope, quarterLabel } from "@/lib/dashboard-views";
import { kpisQueryOptions } from "@/lib/kpi";
import { AttentionPanel } from "./attention-panel";
import { CARD_LINK, DashboardCard } from "./dashboard-card";
import { DashboardSkeleton } from "./dashboard-skeleton";
import { type DashboardLink, KpiStrip } from "./kpi-strip";

const COLORS: Record<KpiStatus, string> = {
  achieved: "var(--positive)",
  on_track: "var(--activity)",
  behind: "var(--warning)",
  upcoming: "var(--muted-foreground)",
};
const DONUT_ORDER = ["achieved", "on_track", "behind", "upcoming"] as const;
const QUARTER_LIMIT = 6;

function percent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

export function MarketingDashboard({
  role,
  scope,
}: {
  role: DashboardRole;
  scope: DashboardScope;
}) {
  const query = useQuery(kpisQueryOptions(scope.year));
  if (query.isError) {
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  }
  if (query.isPending) return <DashboardSkeleton />;
  const today = todayJakarta();
  const roots = kpiTree(query.data.items, today);
  const all = flattenKpis(roots);
  // Staff melihat KPI miliknya, termasuk turunan; lainnya KPI utama tim.
  const own = scope.owner !== undefined;
  const rows = own
    ? all.filter((node) => node.item.pic.id === scope.owner)
    : roots;

  if (rows.length === 0) {
    const other = query.data.years.filter((year) => year !== scope.year);
    return (
      <EmptyState
        title={
          own && all.length > 0
            ? `Belum ada KPI atas nama Anda di ${scope.year}`
            : `Belum ada rencana Marketing ${scope.year}`
        }
        description={
          own && all.length > 0
            ? "Minta admin menghubungkan nama PIC di Hoshin Plan ke akun Anda."
            : other.length > 0
              ? `Rencana yang tersedia: ${other.join(", ")}.`
              : "Rencana diimpor dari halaman Hoshin Plan."
        }
        action={
          <div className="flex flex-wrap justify-center gap-2">
            {all.length === 0
              ? other.map((year) => (
                  <Button key={year} asChild>
                    <Link
                      from="/dashboard"
                      to="."
                      search={(prev) => ({ ...prev, quarter: `${year}-Q1` })}
                    >
                      Lihat {year}
                    </Link>
                  </Button>
                ))
              : null}
            <Button asChild variant="outline" className="border-border">
              <Link
                to="/hoshin"
                search={{ plan: "marketing", year: other[0] ?? scope.year }}
              >
                Buka Hoshin Plan
              </Link>
            </Button>
          </div>
        }
      />
    );
  }
  return <Content {...{ role, scope, today, rows, all, own }} />;
}

function Content({
  role,
  scope,
  today,
  rows,
  all,
  own,
}: {
  role: DashboardRole;
  scope: DashboardScope;
  today: string;
  rows: readonly KpiNode[];
  all: readonly KpiNode[];
  own: boolean;
}) {
  const navigate = useNavigate();
  const link = (search: Record<string, string> = {}): DashboardLink => ({
    to: "/hoshin",
    search: {
      plan: "marketing",
      year: String(scope.year),
      ...(scope.owner ? { pic: scope.owner } : {}),
      ...search,
    },
  });
  const counts = countStatuses(rows);
  const quarter = quarterKpis(rows, scope.quarter);
  const reached = quarter.filter((entry) => entry.reached).length;
  const done = monthsDone(scope.year, today);
  const kinds = own ? "KPI Anda" : "KPI Utama";
  // Pengecualian dihitung dari semua KPI, supaya turunan yang macet ikut terlihat.
  const scoped = own ? rows : all;
  const late = scoped.filter((row) => row.status === "behind").length;
  const unreported = scoped.filter(
    (row) => unreportedMonths(row, today).length > 0,
  ).length;
  const check = scoped.filter((row) => row.notes.length > 0).length;

  return (
    <div className="flex flex-col gap-4 @min-[900px]/dashboard:gap-6">
      <KpiStrip
        scope={scope}
        label="Angka Utama Marketing"
        caption={
          done === 0
            ? `${rows.length} ${kinds} ${scope.year}, belum ada bulan yang selesai`
            : `${rows.length} ${kinds} ${scope.year}, dinilai dari target sampai ${MONTH_LABELS[done - 1]}`
        }
        items={[
          {
            label: "Tercapai",
            value: String(counts.achieved),
            detail: `${percent(counts.achieved / rows.length)} dari ${rows.length} KPI`,
            link: link({ show: "achieved" }),
          },
          {
            label: KPI_STATUS_LABELS.on_track,
            value: String(counts.on_track),
            detail: `${counts.upcoming} belum jatuh tempo`,
            link: link({ show: "on_track" }),
          },
          {
            label: "Tertinggal",
            value: String(counts.behind),
            detail: "Di bawah target kumulatif",
            link: link({ show: "behind" }),
          },
          {
            label: `Target ${quarterLabel(scope)}`,
            value: `${reached}/${quarter.length}`,
            detail: "KPI yang target kuartalnya tercapai",
            link: link(),
          },
        ]}
      />
      <AttentionPanel
        items={[
          {
            label: "KPI Tertinggal",
            count: late,
            detail: own ? "Punya Anda" : "Termasuk KPI turunan",
            icon: TriangleAlert,
            link: link({ show: "behind" }),
          },
          {
            label: "Belum Dilaporkan",
            count: unreported,
            detail: "Ada bulan yang belum diisi",
            icon: ClipboardList,
            link: link({ show: "unreported" }),
          },
          {
            label: "Periksa target KPI",
            count: role === "staff" ? 0 : check,
            detail: "Target atau satuan berbeda dari KPI turunan",
            icon: SearchCheck,
            link: link({ show: "check" }),
          },
        ]}
      />
      <div className="grid gap-4 @min-[900px]/dashboard:gap-6 @min-[900px]/dashboard:grid-cols-2">
        <DashboardCard
          title={`Target ${quarterLabel(scope)}`}
          subtitle={`${kinds} yang punya target di kuartal ini`}
          empty={quarter.length === 0 && "Tidak ada target di kuartal ini."}
          footer={
            quarter.length > QUARTER_LIMIT ? (
              <Link {...link()} className={CARD_LINK}>
                Lihat {quarter.length} KPI
              </Link>
            ) : undefined
          }
        >
          <ul className="flex flex-col gap-3 px-2">
            {quarter.slice(0, QUARTER_LIMIT).map(({ row, target, actual }) => (
              <QuarterItem key={row.item.id} {...{ row, target, actual }} />
            ))}
          </ul>
        </DashboardCard>
        <div className="flex min-w-0 flex-col gap-6">
          <DashboardCard
            title="Status KPI"
            subtitle={`${rows.length} ${kinds} ${scope.year}`}
          >
            <DonutChart
              label="KPI per Status"
              unit="KPI"
              onSelect={(show) => void navigate(link({ show }))}
              items={DONUT_ORDER.map((status) => ({
                key: status,
                label: KPI_STATUS_LABELS[status],
                count: counts[status],
                color: COLORS[status],
              }))}
            />
          </DashboardCard>
          {own ? null : (
            <DashboardCard
              title="Progres per PIC"
              subtitle="Rata-rata capaian terhadap target setahun, termasuk KPI turunan"
            >
              <BarList
                label="Progres per PIC"
                onSelect={(pic) => void navigate(link({ pic }))}
                items={kpiPeople(all).map((person) => ({
                  key: person.key,
                  label: person.name,
                  note: [
                    `${person.rows.length} KPI`,
                    person.counts.behind > 0 &&
                      `${person.counts.behind} tertinggal`,
                  ]
                    .filter(Boolean)
                    .join(", "),
                  value: person.progress,
                  text: percent(person.progress),
                }))}
              />
            </DashboardCard>
          )}
        </div>
      </div>
    </div>
  );
}

function QuarterItem({
  row: { item },
  target,
  actual,
}: {
  row: KpiRow;
  target: number;
  actual: number;
}) {
  return (
    <li className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="line-clamp-2 min-w-0">{item.title}</span>
        <span className="shrink-0 tabular-nums">
          {formatKpi(actual)} / {formatKpi(target)}
        </span>
      </div>
      <span aria-hidden="true" className="block h-2 overflow-hidden bg-muted">
        <span
          className="block h-full rounded-r bg-activity"
          style={{ width: percent(Math.min(1, actual / target)) }}
        />
      </span>
      <span className="text-muted-foreground text-xs">
        {picName(item)}, {item.unit}
      </span>
    </li>
  );
}
