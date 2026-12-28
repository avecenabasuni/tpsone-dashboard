import { todayJakarta } from "@shared/dates";
import { holdsDeals } from "@shared/tenant";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { type ReactNode, useEffect, useSyncExternalStore } from "react";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
  ALL_MONTHS,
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
  queue: z.enum(["stale", "poc", "certs"]).optional().catch(undefined),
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

function pageTitle(role: DashboardRole, division: DashboardDivision) {
  if (division === "all") return "Dashboard Eksekutif";
  const name = DASHBOARD_DIVISION_LABELS[division];
  if (role === "staff") return "Pekerjaan Saya";
  if (role === "spv") return `Dashboard Tim ${name}`;
  return `Dashboard ${name}`;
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
  const reportScope = teamScopeLabel(teamScope(access, selected));
  const { title, description } =
    tab === "report"
      ? {
          title:
            month === ALL_MONTHS
              ? "Laporan Seluruh Periode"
              : "Laporan Bulanan",
          description: tps
            ? `Data Anda untuk ${reportScope.replace(/^Semua\b/, "semua")}`
            : reportScope,
        }
      : {
          title: pageTitle(role, division),
          description:
            role === "staff"
              ? (canPreview ? "Data Anda di " : "") +
                DASHBOARD_DIVISION_LABELS[division]
              : undefined,
        };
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

  const toolbar = (currency: ReactNode) => (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <PageHeader
          title={title}
          description={tab === "report" ? undefined : description}
        />
        {!marketing && (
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
            label="Isi Dashboard"
            options={[
              { value: "summary", label: "Ringkasan" },
              {
                value: "report",
                label: tps ? "Laporan Saya" : "Laporan Tim",
              },
            ]}
          />
        )}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 @min-[900px]/dashboard:ml-auto @min-[900px]/dashboard:justify-end">
        {tab === "summary" && divisions.length > 1 && (
          <Select
            value={division}
            onValueChange={(view) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  view: view as DashboardDivision,
                }),
                replace: true,
              })
            }
          >
            <SelectTrigger aria-label="Divisi" className="h-10 gap-2 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {divisions.map((value) => (
                <SelectItem key={value} value={value}>
                  {DASHBOARD_DIVISION_LABELS[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {canPreview && (
          <Select
            value={role}
            onValueChange={(next) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  as:
                    next === "executive" ? undefined : (next as DashboardRole),
                }),
                replace: true,
              })
            }
          >
            <SelectTrigger
              aria-label="Pratinjau Peran"
              className="h-10 gap-2 text-sm"
            >
              <SelectValue>
                {role === "executive"
                  ? "Pratinjau Peran"
                  : `Pratinjau ${DASHBOARD_ROLE_LABELS[role]}`}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {DASHBOARD_ROLES.map((value) => (
                <SelectItem key={value} value={value}>
                  {value === "executive"
                    ? "Tampilan Saya"
                    : DASHBOARD_ROLE_LABELS[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {tab === "report" ? (
          <MonthPicker
            value={month}
            onChange={setMonth}
            className="w-full sm:w-auto"
          />
        ) : (
          <QuarterPicker
            value={scope}
            onChange={(next) =>
              void navigate({
                search: (prev) => ({ ...prev, quarter: quarterKey(next) }),
              })
            }
            className="gap-0 rounded-lg bg-raised ring-1 ring-inset ring-input [&_button]:border-none [&_button]:bg-transparent [&_button]:shadow-none [&_[role=combobox]]:min-w-0 [&_[role=combobox]]:px-1"
          />
        )}

        {currency}
      </div>
    </div>
  );
  return (
    <div className="@container/dashboard page-stack">
      {tab === "summary" && division === "all" ? (
        <ExecutiveDashboard
          scope={scope}
          admin={me.actor.role === "admin"}
          toolbar={toolbar}
        />
      ) : (
        <>
          {tab === "report" || division !== "ps" ? toolbar(null) : null}
          {tab === "summary" ? (
            <Summary
              key={`${role}-${division}`}
              role={role}
              toolbar={toolbar}
              division={division}
              scope={scope}
            />
          ) : (
            <ReportView
              key={tps ?? "team"}
              embedded
              title={title}
              description={description ?? ""}
              month={month}
              tps={tps}
              queue={search.queue}
              onQueueChange={(queue) =>
                void navigate({
                  search: (prev) => ({ ...prev, queue }),
                  resetScroll: false,
                  replace: true,
                })
              }
              onMonthChange={setMonth}
            />
          )}
        </>
      )}
    </div>
  );
}

function Summary({
  toolbar,
  role,
  division,
  scope,
}: {
  role: DashboardRole;
  division: DashboardDivision;
  toolbar: (currency: ReactNode) => ReactNode;
  scope: DashboardScope;
}) {
  if (division === "all") {
    return null;
  }
  if (division === "marketing") {
    return <MarketingDashboard role={role} scope={scope} />;
  }
  const divisionRole = role === "executive" ? "manager" : role;
  return division === "ps" ? (
    <CommercialDashboard role={divisionRole} scope={scope} toolbar={toolbar} />
  ) : (
    <TechnicalDashboard role={divisionRole} scope={scope} />
  );
}
