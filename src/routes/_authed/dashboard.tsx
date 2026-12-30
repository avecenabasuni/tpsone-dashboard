import { todayJakarta } from "@shared/dates";
import { holdsDeals } from "@shared/tenant";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { MoreHorizontal } from "lucide-react";
import {
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { z } from "zod";
import { CommercialDashboard } from "@/components/dashboard/commercial-dashboard";
import { DashboardSkeleton } from "@/components/dashboard/dashboard-skeleton";
import { ExecutiveDashboard } from "@/components/dashboard/executive-dashboard";
import { QuarterPicker } from "@/components/dashboard/quarter-picker";
import { TechnicalDashboard } from "@/components/dashboard/technical-dashboard";
import { MonthPicker } from "@/components/month-picker";
import { PageHeader } from "@/components/page-header";
import { SegmentedControl } from "@/components/segmented-control";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePageTitle } from "@/hooks/use-page-title";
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

const MarketingDashboard = lazy(() =>
  import("@/components/dashboard/marketing-dashboard").then((m) => ({
    default: m.MarketingDashboard,
  })),
);
const ReportView = lazy(() =>
  import("@/components/report-view").then((m) => ({ default: m.ReportView })),
);

function DashboardPage() {
  const [currencySlot, setCurrencySlot] = useState<HTMLDivElement | null>(null);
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
  usePageTitle(tab === "report" ? "Report" : "Dashboard");
  const mobile = useIsMobile();
  const reportLabel = tps ? "Laporan Saya" : "Laporan Tim";
  const title = tab === "report" ? reportLabel : pageTitle(role, division);
  const description =
    tab === "summary" && role === "staff"
      ? (canPreview ? "Data Anda di " : "") +
        DASHBOARD_DIVISION_LABELS[division]
      : undefined;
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

  // The selected dashboard owns the currency, while the controls stay mounted.
  const toolbar = (currency: ReactNode) =>
    currencySlot && currency ? createPortal(currency, currencySlot) : null;
  const divisionPicker = divisions.length > 1 && (
    <Select
      value={division}
      onValueChange={(view) =>
        void navigate({
          search: (prev) => ({
            ...prev,
            view: view as DashboardDivision,
            tab: view === "marketing" ? undefined : prev.tab,
            queue: undefined,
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
  );
  const rolePicker = canPreview && (
    <Select
      value={role}
      onValueChange={(next) =>
        void navigate({
          search: (prev) => ({
            ...prev,
            as: next === "executive" ? undefined : (next as DashboardRole),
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
  );
  const period =
    tab === "report" ? (
      <MonthPicker
        value={month}
        onChange={setMonth}
        compact
        className="min-w-0"
      />
    ) : (
      <QuarterPicker
        value={scope}
        onChange={(next) =>
          void navigate({
            search: (prev) => ({ ...prev, quarter: quarterKey(next) }),
          })
        }
        className="min-w-0 gap-0 max-sm:[&_button]:w-8 max-sm:[&_[role=combobox]]:w-auto max-sm:[&_[role=combobox]]:gap-0.5 rounded-lg bg-raised ring-1 ring-inset ring-input [&_button]:border-none [&_button]:bg-transparent [&_button]:shadow-none [&_[role=combobox]]:min-w-0 [&_[role=combobox]]:px-1"
      />
    );

  const tabOptions: { value: Tab; label: string }[] = [
    { value: "summary", label: "Ringkasan" },
    { value: "report", label: reportLabel },
  ];
  const changeTab = (next: Tab) =>
    void navigate({
      search: (prev) => ({
        ...prev,
        tab: next === "summary" ? undefined : next,
      }),
      replace: true,
    });
  const currency = <div className="contents" ref={setCurrencySlot} />;
  const hasCurrency =
    tab === "summary" && (division === "all" || division === "ps");
  const heading = <PageHeader title={title} description={description} />;
  return (
    <div className="@container/dashboard page-stack">
      {mobile ? (
        <div className="relative flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2 max-[370px]:pr-11 max-[370px]:[&_h1]:text-2xl">
            {heading}
            {tab === "report" && division !== "all" && (
              <span className="text-muted-foreground text-sm">
                {DASHBOARD_DIVISION_LABELS[division]}
              </span>
            )}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {marketing ? (
              divisionPicker
            ) : (
              <Select value={tab} onValueChange={(v) => changeTab(v as Tab)}>
                <SelectTrigger
                  aria-label="Isi Dashboard"
                  className="gap-1 px-2 text-sm"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {tabOptions.map(({ value, label }) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {period}
            {((!marketing && divisionPicker) || rolePicker || hasCurrency) && (
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="max-[370px]:absolute max-[370px]:right-0 max-[370px]:top-0"
                    aria-label="Pengaturan tampilan Dashboard"
                  >
                    <MoreHorizontal />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  aria-label="Pengaturan tampilan Dashboard"
                  align="end"
                  className="flex w-60 flex-col gap-3 [&_[role=combobox]]:w-full"
                >
                  {!marketing && divisionPicker}
                  {rolePicker}
                  {currency}
                </PopoverContent>
              </Popover>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            {heading}
            {!marketing && (
              <SegmentedControl
                value={tab}
                onChange={changeTab}
                label="Isi Dashboard"
                options={tabOptions}
              />
            )}
          </div>
          <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
            {divisionPicker}
            {rolePicker}
            {period}
            {currency}
          </div>
        </div>
      )}
      <Suspense key={`${tab}-${division}`} fallback={<DashboardSkeleton />}>
        {tab === "summary" && division === "all" ? (
          <ExecutiveDashboard
            scope={scope}
            admin={me.actor.role === "admin"}
            toolbar={toolbar}
          />
        ) : (
          <>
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
                key={`${tps ?? "team"}-${division}`}
                division={
                  division === "ps" || division === "tps" ? division : undefined
                }
                embedded
                title={title}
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
      </Suspense>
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
