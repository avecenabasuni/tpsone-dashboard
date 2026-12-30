// Dashboard Marketing: KPI tercapai, sesuai jadwal, dan tertinggal, target
// kuartal ini, serta progres per PIC. Angkanya dari Hoshin Plan Marketing.
import { todayJakarta } from "@shared/dates";
import { monthsDone } from "@shared/hoshin";
import {
  countStatuses,
  flattenKpis,
  formatKpi,
  KPI_STATUS_LABELS,
  type KpiNode,
  kpiPeople,
  kpiTree,
  picName,
  quarterKpis,
  unreportedMonths,
} from "@shared/kpi";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ChevronRight,
  ClipboardList,
  SearchCheck,
  TriangleAlert,
} from "lucide-react";
import { BarList } from "@/components/charts/bar-list";
import { EmptyState } from "@/components/empty-state";
import { KpiStatusChart } from "@/components/kpi/kpi-status-chart";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import type { DashboardRole } from "@/lib/dashboard-insights";
import { type DashboardScope, quarterLabel } from "@/lib/dashboard-views";
import { kpisQueryOptions } from "@/lib/kpi";
import { AttentionPanel } from "./attention-panel";
import { CARD_LINK, DashboardCard, dashboardPair } from "./dashboard-card";
import { DashboardSkeleton } from "./dashboard-skeleton";
import { type DashboardLink, KpiStrip } from "./kpi-strip";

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
            ? `Belum ada KPI untuk Anda pada ${scope.year}.`
            : `Belum ada rencana Marketing untuk ${scope.year}.`
        }
        description={
          own && all.length > 0
            ? "Jika Anda sudah ditunjuk sebagai PIC, minta admin memeriksa akun Anda di Hoshin Plan."
            : other.length > 0
              ? "Pilih tahun yang tersedia untuk melihat rencana Marketing."
              : "Rencana Marketing akan muncul setelah diimpor di Hoshin Plan."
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
                      Lihat rencana {year}
                    </Link>
                  </Button>
                ))
              : null}
            <Button asChild variant="outline" className="border-border">
              <Link
                to="/hoshin"
                search={{
                  plan: "marketing",
                  year: scope.year,
                }}
              >
                Buka Hoshin Plan
              </Link>
            </Button>
          </div>
        }
      />
    );
  }
  return (
    <Content
      updating={query.isFetching}
      {...{ role, scope, today, rows, all, own }}
    />
  );
}

function Content({
  updating,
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
  updating: boolean;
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
  const kinds = own ? "KPI Anda" : "KPI utama";
  const statusTitle = own ? "Status KPI Anda" : "Status KPI Utama";
  // Pengecualian dihitung dari semua KPI, supaya turunan yang macet ikut terlihat.
  const scoped = own ? rows : all;
  const late = scoped.filter((row) => row.status === "behind");
  const achieved = counts.achieved / rows.length;
  const people = own ? [] : kpiPeople(all);
  const unreported = scoped.filter(
    (row) => unreportedMonths(row, today).length > 0,
  ).length;
  const check = scoped.filter((row) => row.notes.length > 0).length;

  return (
    <div
      aria-busy={updating}
      className="dashboard-groups flex flex-col gap-4 @min-[900px]/dashboard:gap-6"
    >
      <KpiStrip
        scope={scope}
        label="Angka Utama Marketing"
        progress={achieved}
        items={[
          {
            label: "Pencapaian KPI Tahunan",
            value: `${counts.achieved} dari ${rows.length}`,
            detail: `${percent(achieved)} ${kinds} mencapai target tahun ${scope.year}.`,
            link: link({ show: "achieved" }),
          },
          {
            label: `Capaian Q${scope.quarter}`,
            value: quarter.length ? `${reached} dari ${quarter.length}` : "–",
            detail: quarter.length ? undefined : "Belum ada target.",
            link: link(),
          },
          {
            label: KPI_STATUS_LABELS.behind,
            value: `${counts.behind} KPI`,
            link: link({ show: "behind" }),
          },
        ]}
      >
        <KpiStatusChart
          done={done}
          title={statusTitle}
          year={scope.year}
          counts={counts}
          onSelect={(show) => void navigate(link({ show }))}
        />
      </KpiStrip>
      <div
        className={
          own
            ? "grid"
            : dashboardPair(
                Math.min(quarter.length, QUARTER_LIMIT),
                people.length,
              )
        }
      >
        <DashboardCard
          title={`Target ${quarterLabel(scope)}`}
          info={`Realisasi ${kinds} dibandingkan dengan target kuartal`}
          empty={quarter.length === 0 && "Tidak ada target di kuartal ini."}
          footer={
            quarter.length > QUARTER_LIMIT ? (
              <Link {...link()} className={CARD_LINK}>
                Lihat semua KPI ({quarter.length})
              </Link>
            ) : undefined
          }
        >
          <BarList
            compact
            highlight={quarter[0]?.row.item.id}
            label={`Target ${quarterLabel(scope)}`}
            items={quarter
              .slice(0, QUARTER_LIMIT)
              .map(({ row: { item }, target, actual }) => ({
                key: item.id,
                renderRow: (content: React.ReactNode, className: string) => (
                  <Link {...link({ kpi: item.code })} className={className}>
                    {content}
                  </Link>
                ),
                label: item.title,
                note: [picName(item), item.unit].filter(Boolean).join(", "),
                value: Math.min(1, actual / target),
                text: `${formatKpi(actual)} / ${formatKpi(target)}`,
              }))}
          />
        </DashboardCard>
        {own ? null : (
          <DashboardCard
            title="Progres per PIC"
            empty={people.length === 0 && "Belum ada KPI per PIC."}
            info="Rata-rata pencapaian target tahunan, termasuk KPI turunan"
          >
            <BarList
              compact
              highlight={people[0]?.key}
              label="Progres per PIC"
              onSelect={(pic) => void navigate(link({ pic }))}
              items={people.map((person) => ({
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
      <AttentionPanel
        actions={
          <Link
            {...link()}
            className="control-focus inline-flex min-h-9 items-center gap-1 rounded-md text-sm font-medium text-link hover:underline"
          >
            Lihat semua KPI <ChevronRight className="size-4" aria-hidden />
          </Link>
        }
        items={[
          {
            label: "KPI Tertinggal",
            count: late.length,
            urgency: "warning",
            detail: own ? "Di bawah target kumulatif" : "Termasuk KPI turunan",
            icon: TriangleAlert,
            link: link({ show: "behind" }),
          },
          {
            label: "KPI Belum Dilaporkan",
            count: unreported,
            detail: "Realisasi bulanan belum lengkap",
            icon: ClipboardList,
            link: link({ show: "unreported" }),
          },
          {
            label: "Target KPI Tidak Sesuai",
            count: role === "staff" ? 0 : check,
            detail: "Target atau satuan berbeda dari KPI induk",
            icon: SearchCheck,
            link: link({ show: "check" }),
          },
        ]}
      />

      {late.length > 0 && (
        <DashboardCard
          title="KPI Tertinggal"
          info={
            own
              ? "KPI Anda yang belum mencapai target kumulatif"
              : "KPI utama dan turunan yang belum mencapai target kumulatif"
          }
          footer={
            late.length > QUARTER_LIMIT ? (
              <Link {...link({ show: "behind" })} className={CARD_LINK}>
                Lihat semua KPI tertinggal ({late.length})
              </Link>
            ) : undefined
          }
        >
          <ul className="divide-y divide-border/60 text-sm">
            {late.slice(0, QUARTER_LIMIT).map(({ item, actual, due }) => (
              <li key={item.id}>
                <Link
                  {...link({ show: "behind", kpi: item.code })}
                  className="control-focus -mx-2 grid gap-x-4 gap-y-1 rounded-lg px-2 py-3 hover:bg-raised @2xl/dashboard:grid-cols-[2fr_1fr_1fr_auto] @2xl/dashboard:items-center [overflow-wrap:anywhere]"
                >
                  <span className="font-semibold">{item.title}</span>
                  <span className="text-muted-foreground">{picName(item)}</span>
                  <span className="tabular-nums">
                    {formatKpi(actual)} dari {formatKpi(due)} {item.unit}
                  </span>
                  <span className="flex items-center gap-1 font-semibold text-primary">
                    Lihat rincian{" "}
                    <ChevronRight className="size-4" aria-hidden />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </DashboardCard>
      )}
    </div>
  );
}
