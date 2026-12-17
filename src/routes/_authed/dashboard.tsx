import { useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useSyncExternalStore } from "react";
import { z } from "zod";
import { DASHBOARDS } from "@/components/dashboard/role-dashboards";
import { MonthPicker } from "@/components/month-picker";
import { PageHeader } from "@/components/page-header";
import { QueryError } from "@/components/query-error";
import { ReportView } from "@/components/report-view";
import { SegmentedControl } from "@/components/segmented-control";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DASHBOARD_ROLE_LABELS,
  DASHBOARD_ROLES,
  type DashboardRole,
  resolveDashboardRole,
} from "@/lib/dashboard-insights";
import {
  currentMonth,
  monthToRestore,
  rememberMonth,
} from "@/lib/report-month";
import { reportQueryOptions } from "@/lib/reports";
import { teamScope, teamScopeLabel } from "@/lib/team-scope";
import { getSelected, subscribeSelection } from "@/lib/tenant-selection";

const TABS = ["summary", "report"] as const;
type Tab = (typeof TABS)[number];

const searchSchema = z.object({
  month: z.string().optional(),
  tab: z.enum(TABS).optional().catch(undefined),
  /** Pratinjau susunan role lain; hanya dipakai untuk GM dan Admin. */
  as: z
    .enum(["executive", "manager", "spv", "staff"])
    .optional()
    .catch(undefined),
});

export const Route = createFileRoute("/_authed/dashboard")({
  validateSearch: searchSchema,
  // Kembali dari halaman lain lewat link tanpa `?month`: pulihkan bulan
  // terakhir yang dipilih di halaman ini.
  beforeLoad: ({ search }) => {
    const month = search.month ? undefined : monthToRestore("dashboard");
    if (month)
      throw redirect({
        to: "/dashboard",
        search: { ...search, month },
        replace: true,
      });
  },
  component: DashboardPage,
});

const TITLES: Record<DashboardRole, { title: string; description: string }> = {
  executive: {
    title: "Dashboard eksekutif",
    description: "Pipeline, tren, dan perbandingan seluruh tim yang dipilih.",
  },
  manager: {
    title: "Dashboard departemen",
    description:
      "Tren enam bulan, performa anggota, dan project yang tertahan.",
  },
  spv: {
    title: "Dashboard tim",
    description: "Kondisi tiap anggota tim dan hal yang perlu ditindaklanjuti.",
  },
  staff: {
    title: "Dashboard kerja",
    description:
      "Pipeline Anda, tugas yang menunggu, dan aktivitas minggu ini.",
  },
};

function DashboardPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const me = Route.useRouteContext({ select: (context) => context.me });
  const month = search.month ?? currentMonth();
  useEffect(() => rememberMonth("dashboard", month), [month]);

  const role = resolveDashboardRole(me.actor.role, search.as);
  const canPreview = me.actor.role === "gm" || me.actor.role === "admin";
  const tab: Tab = search.tab ?? "summary";
  // Dashboard Staff selalu angka pribadi, juga saat GM/Admin melihat pratinjaunya.
  const tps = role === "staff" ? me.actor.personnelId : undefined;

  const selected = useSyncExternalStore(
    subscribeSelection,
    getSelected,
    getSelected,
  );
  const access = me.tenants.access;
  const eyebrow =
    access.length > 1
      ? `Dashboard · ${teamScopeLabel(teamScope(access, selected))}`
      : "Dashboard";

  const setMonth = (next: string) => {
    // Dicatat sebelum navigasi: `beforeLoad` membaca catatan ini saat URL
    // kembali tanpa `month` (pilih bulan berjalan).
    rememberMonth("dashboard", next);
    void navigate({
      search: (prev) => ({
        ...prev,
        month: next === currentMonth() ? undefined : next,
      }),
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageHeader
          eyebrow={eyebrow}
          title={TITLES[role].title}
          description={TITLES[role].description}
        />
        <MonthPicker
          value={month}
          onChange={setMonth}
          className="w-full sm:w-auto"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          value={tab}
          onChange={(next) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                tab: next === "summary" ? undefined : next,
              }),
              replace: true,
            })
          }
          label="Isi dashboard"
          options={[
            { value: "summary", label: "Ringkasan" },
            { value: "report", label: "Laporan lengkap" },
          ]}
        />
        {canPreview ? (
          <div className="flex min-w-0 max-w-full items-center gap-3">
            <span className="hidden text-muted-foreground text-sm sm:inline">
              Tampilan
            </span>
            <SegmentedControl
              value={role}
              onChange={(next) =>
                void navigate({
                  search: (prev) => ({
                    ...prev,
                    as: next === "executive" ? undefined : next,
                  }),
                  replace: true,
                })
              }
              label="Tampilan dashboard"
              className="max-w-full overflow-x-auto"
              options={DASHBOARD_ROLES.map((value) => ({
                value,
                label: DASHBOARD_ROLE_LABELS[value],
              }))}
            />
          </div>
        ) : null}
      </div>

      {tab === "summary" ? (
        <RoleSummary
          key={role}
          role={role}
          month={month}
          tps={tps}
          firstName={me.actor.shortName}
          preview={canPreview && role !== "executive"}
        />
      ) : (
        <ReportView
          embedded
          title={TITLES[role].title}
          description={TITLES[role].description}
          month={month}
          tps={tps}
          onMonthChange={setMonth}
        />
      )}
    </div>
  );
}

function RoleSummary({
  role,
  month,
  tps,
  firstName,
  preview,
}: {
  role: DashboardRole;
  month: string;
  tps: string | undefined;
  firstName: string;
  preview: boolean;
}) {
  const query = useQuery(reportQueryOptions(month, tps));
  if (query.isPending) return <SummarySkeleton />;
  if (query.isError) {
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  }
  const Dashboard = DASHBOARDS[role];
  return (
    <div className="motion-dim" aria-busy={query.isPlaceholderData}>
      <Dashboard report={query.data} firstName={firstName} preview={preview} />
    </div>
  );
}

/** Kerangka seukuran dashboard: deck tinggi lalu dua kartu. */
function SummarySkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <span className="sr-only">Memuat dashboard…</span>
      <Skeleton className="h-[420px] rounded-[28px]" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Skeleton className="h-80 rounded-xl" />
        <Skeleton className="h-80 rounded-xl" />
      </div>
    </div>
  );
}
