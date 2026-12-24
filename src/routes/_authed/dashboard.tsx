import { todayJakarta } from "@shared/dates";
import { holdsDeals } from "@shared/tenant";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useSyncExternalStore } from "react";
import { z } from "zod";
import { CommercialDashboard } from "@/components/dashboard/commercial-dashboard";
import { ExecutiveDashboard } from "@/components/dashboard/executive-dashboard";
import { MarketingDashboard } from "@/components/dashboard/marketing-dashboard";
import { QuarterPicker } from "@/components/dashboard/quarter-picker";
import { TechnicalDashboard } from "@/components/dashboard/technical-dashboard";
import { MonthPicker } from "@/components/month-picker";
import { PageHeader } from "@/components/page-header";
import { ReportView } from "@/components/report-view";
import { SegmentedControl } from "@/components/segmented-control";
import {
  DASHBOARD_ROLE_LABELS,
  DASHBOARD_ROLES,
  type DashboardRole,
  resolveDashboardRole,
} from "@/lib/dashboard-insights";
import {
  DASHBOARD_DIVISION_LABELS,
  type DashboardDivision,
  type DashboardScope,
  dashboardDivisions,
  divisionOptions,
  parseQuarter,
  quarterKey,
  resolveDivision,
} from "@/lib/dashboard-views";
import {
  currentMonth,
  monthToRestore,
  rememberMonth,
} from "@/lib/report-month";
import { teamScope, teamScopeLabel } from "@/lib/team-scope";
import { getSelected, subscribeSelection } from "@/lib/tenant-selection";

const TABS = ["summary", "report"] as const;
type Tab = (typeof TABS)[number];

const searchSchema = z.object({
  month: z.string().optional(),
  /** Kuartal Ringkasan, misalnya `2027-Q1`. */
  quarter: z
    .string()
    .regex(/^\d{4}-Q[1-4]$/)
    .optional()
    .catch(undefined),
  view: z.enum(["all", "ps", "tps", "marketing"]).optional().catch(undefined),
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

function pageTitle(
  role: DashboardRole,
  division: DashboardDivision,
): { title: string; description: string } {
  if (role === "executive" && division === "all") {
    return {
      title: "Dashboard eksekutif",
      description:
        "Pencapaian target, PS dan TPS, deal terbesar, dan risiko teknis.",
    };
  }
  const name = DASHBOARD_DIVISION_LABELS[division];
  if (division === "marketing") {
    return {
      title:
        role === "staff" ? "Dashboard kerja Marketing" : "Dashboard Marketing",
      description:
        role === "staff"
          ? "KPI Anda, target kuartal ini, dan yang belum dilaporkan."
          : "Capaian Hoshin Plan, target kuartal ini, dan progres per PIC.",
    };
  }
  const technical = division === "tps";
  if (role === "staff") {
    return {
      title: `Dashboard kerja ${name}`,
      description: technical
        ? "Tugas, POC, posisi stage, dan sertifikasi Anda."
        : "Pipeline, deal yang harus ditutup, dan lisensi customer Anda.",
    };
  }
  if (role === "spv") {
    return {
      title: `Dashboard tim ${name}`,
      description: technical
        ? "Beban kerja, POC, aktivitas, dan sertifikasi tim."
        : "Pipeline per orang, deal yang tertahan, dan renewal tim.",
    };
  }
  return {
    title: `Dashboard departemen ${name}`,
    description: technical
      ? "Hasil POC, waktu per stage, dan kesiapan sertifikasi per brand."
      : "Pencapaian brand terhadap target, forecast, dan renewal.",
  };
}

function DashboardPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const me = Route.useRouteContext({ select: (context) => context.me });
  const month = search.month ?? currentMonth();
  useEffect(() => rememberMonth("dashboard", month), [month]);

  const role = resolveDashboardRole(me.actor.role, search.as);
  const canPreview = me.actor.role === "gm" || me.actor.role === "admin";
  // Dashboard Staff selalu angka pribadi, juga saat GM/Admin melihat pratinjaunya.
  const tps = role === "staff" ? me.actor.personnelId : undefined;

  const selected = useSyncExternalStore(
    subscribeSelection,
    getSelected,
    getSelected,
  );
  const access = me.tenants.access;
  const selectedDivisions = dashboardDivisions(access, selected);
  const divisions = divisionOptions(role, selectedDivisions);
  const division = resolveDivision(role, selectedDivisions, search.view);
  // Laporan lengkap berisi angka deal, yang tidak dimiliki Marketing.
  const marketing = division === "marketing";
  const tab: Tab = marketing ? "summary" : (search.tab ?? "summary");
  const eyebrow =
    access.length > 1 && !marketing
      ? `Dashboard · ${teamScopeLabel(teamScope(access, selected))}`
      : "Dashboard";
  const { title, description } = pageTitle(role, division);
  const scope: DashboardScope = {
    ...parseQuarter(search.quarter, todayJakarta()),
    owner: tps,
    // Hanya dikirim bila mempersempit tim yang dipilih.
    division:
      division !== "all" &&
      division !== "marketing" &&
      new Set(selectedDivisions.filter(holdsDeals)).size > 1
        ? division
        : undefined,
  };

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
        <PageHeader eyebrow={eyebrow} title={title} description={description} />
        {tab === "summary" ? (
          <QuarterPicker
            value={scope}
            onChange={(next) =>
              void navigate({
                search: (prev) => ({ ...prev, quarter: quarterKey(next) }),
              })
            }
            className="w-full sm:w-auto"
          />
        ) : (
          <MonthPicker
            value={month}
            onChange={setMonth}
            className="w-full sm:w-auto"
          />
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        {marketing ? null : (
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
        )}
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-3">
          {tab === "summary" && divisions.length > 1 ? (
            <SegmentedControl
              value={division}
              onChange={(view) =>
                void navigate({
                  search: (prev) => ({ ...prev, view }),
                  replace: true,
                })
              }
              label="Divisi"
              options={divisions.map((value) => ({
                value,
                label: DASHBOARD_DIVISION_LABELS[value],
              }))}
            />
          ) : null}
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
      </div>

      {tab === "summary" ? (
        <Summary
          key={`${role}-${division}`}
          role={role}
          division={division}
          scope={scope}
          admin={me.actor.role === "admin"}
        />
      ) : (
        <ReportView
          embedded
          title={title}
          description={description}
          month={month}
          tps={tps}
          onMonthChange={setMonth}
        />
      )}
    </div>
  );
}

function Summary({
  role,
  division,
  scope,
  admin,
}: {
  role: DashboardRole;
  division: DashboardDivision;
  scope: DashboardScope;
  admin: boolean;
}) {
  if (division === "all") {
    return <ExecutiveDashboard scope={scope} admin={admin} />;
  }
  if (division === "marketing") {
    return <MarketingDashboard role={role} scope={scope} />;
  }
  const Division = division === "ps" ? CommercialDashboard : TechnicalDashboard;
  // GM dan Admin yang memilih satu divisi melihat susunan Manager divisi itu.
  return (
    <Division role={role === "executive" ? "manager" : role} scope={scope} />
  );
}
